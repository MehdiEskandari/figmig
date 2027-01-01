from __future__ import annotations

import io
import tempfile
import unittest
import warnings
import zipfile
from pathlib import Path
from unittest import mock

from apps.converter_app import pipeline
from apps.converter_app.pipeline import build_import_integrity_report


class FigBundleSafetyTests(unittest.TestCase):
    def make_bundle(self, *, canvas=b"canvas", metadata=b"{}", extra=()):
        output = io.BytesIO()
        with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("canvas.fig", canvas)
            archive.writestr("meta.json", metadata)
            archive.writestr("thumbnail.png", b"png")
            for name, body in extra:
                archive.writestr(name, body)
        return output.getvalue()

    def test_all_expansion_budgets_fail_before_any_member_read(self):
        fixtures = [
            ("MAX_FIG_BUNDLE_MEMBER_BYTES", 1024, self.make_bundle(canvas=b"x" * 4096)),
            ("MAX_FIG_BUNDLE_BYTES", 1024, self.make_bundle(extra=[("images/a", b"a" * 700), ("images/b", b"b" * 700)])),
            ("MAX_FIG_BUNDLE_METADATA_BYTES", 8, self.make_bundle(metadata=b'{"long": "metadata"}')),
            ("MAX_FIG_BUNDLE_FILES", 3, self.make_bundle(extra=[("unused/", b"")])),
        ]
        for constant, limit, content in fixtures:
            with self.subTest(constant=constant), tempfile.TemporaryDirectory() as temporary:
                source = Path(temporary) / "bomb.fig"
                source.write_bytes(content)
                with mock.patch.object(pipeline, constant, limit), \
                     mock.patch.object(zipfile.ZipFile, "open", side_effect=AssertionError("decompressed before validation")), \
                     mock.patch.object(pipeline, "run_decoder") as decoder:
                    with self.assertRaises(pipeline.FigArchiveError):
                        pipeline.convert_fig_to_manifest(source, Path(temporary) / "job", "http://localhost/jobs/fixture")
                    decoder.assert_not_called()
                    self.assertFalse((Path(temporary) / "job/input/canvas.fig").exists())

    def test_duplicate_required_entry_is_rejected(self):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            content = self.make_bundle(extra=[("canvas.fig", b"replacement")])
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            with self.assertRaisesRegex(pipeline.FigArchiveError, "duplicate"):
                pipeline.validate_fig_bundle_archive(archive)

    def test_member_reader_always_passes_a_bounded_decompression_read_size(self):
        archive = mock.MagicMock()
        archive.getinfo.return_value.file_size = 16
        stream = archive.open.return_value.__enter__.return_value
        stream.read.return_value = b"canvas-fixture"
        self.assertEqual(pipeline.read_fig_bundle_member(archive, "canvas.fig"), b"canvas-fixture")
        stream.read.assert_called_once_with(17)

    def test_valid_bundle_is_accepted_and_metadata_must_be_an_object(self):
        with zipfile.ZipFile(io.BytesIO(self.make_bundle())) as archive:
            pipeline.validate_fig_bundle_archive(archive)
        for metadata in (b"[]", b"null", b"invalid-json"):
            with self.subTest(metadata=metadata), tempfile.TemporaryDirectory() as temporary:
                source = Path(temporary) / "invalid.fig"
                source.write_bytes(self.make_bundle(metadata=metadata))
                with mock.patch.object(pipeline, "run_decoder") as decoder:
                    with self.assertRaises(pipeline.FigArchiveError):
                        pipeline.convert_fig_to_manifest(source, Path(temporary) / "job", "http://localhost/jobs/fixture")
                    decoder.assert_not_called()


class ImportIntegrityReportTests(unittest.TestCase):
    def test_distinguishes_source_missing_from_converter_output_missing(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_dir:
            job_dir = Path(temporary_dir)
            present_ref = "a" * 40
            source_missing_ref = "b" * 40
            output_missing_ref = "c" * 40
            present_path = job_dir / "assets" / "images" / f"{present_ref}.png"
            present_path.parent.mkdir(parents=True)
            present_path.write_bytes(b"valid-image-fixture")

            report = build_import_integrity_report(
                {present_ref, source_missing_ref, output_missing_ref},
                {
                    present_ref: f"assets/images/{present_ref}.png",
                    output_missing_ref: f"assets/images/{output_missing_ref}.png",
                },
                job_dir,
            )

        self.assertEqual(report["status"], "degraded")
        self.assertEqual(report["referencedImageCount"], 3)
        self.assertEqual(report["resolvedImageCount"], 1)
        self.assertEqual(
            report["missingAssets"],
            [
                {
                    "assetType": "image",
                    "assetRef": source_missing_ref,
                    "reason": "source_missing",
                },
                {
                    "assetType": "image",
                    "assetRef": output_missing_ref,
                    "reason": "converter_output_missing",
                },
            ],
        )

    def test_rejects_mapping_that_escapes_the_job_directory(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_dir:
            job_dir = Path(temporary_dir) / "job"
            job_dir.mkdir()
            image_ref = "d" * 40
            outside = Path(temporary_dir) / "outside.png"
            outside.write_bytes(b"not-a-job-asset")

            report = build_import_integrity_report(
                {image_ref},
                {image_ref: "../outside.png"},
                job_dir,
            )

        self.assertEqual(report["status"], "degraded")
        self.assertEqual(report["missingAssets"][0]["reason"], "converter_output_missing")

    def test_complete_report_has_no_missing_assets(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_dir:
            job_dir = Path(temporary_dir)
            image_ref = "e" * 40
            relative_path = f"assets/images/{image_ref}.png"
            target = job_dir / relative_path
            target.parent.mkdir(parents=True)
            target.write_bytes(b"valid-image-fixture")

            report = build_import_integrity_report(
                {image_ref},
                {image_ref: relative_path},
                job_dir,
            )

        self.assertEqual(
            report,
            {
                "status": "complete",
                "referencedImageCount": 1,
                "resolvedImageCount": 1,
                "missingAssets": [],
            },
        )


if __name__ == "__main__":
    unittest.main()
