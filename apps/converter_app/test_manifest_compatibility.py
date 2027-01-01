from __future__ import annotations

import hashlib
import tempfile
import unittest
from pathlib import Path

from apps.converter_app.manifest_compatibility import (
    CURRENT_CONVERSION_CAPABILITIES,
    analyze_manifest_compatibility,
    build_conversion_provenance,
)


class ManifestCompatibilityTests(unittest.TestCase):
    def test_builds_content_derived_converter_and_parser_provenance(self) -> None:
        with tempfile.TemporaryDirectory(prefix="figmig-provenance-") as temporary:
            root = Path(temporary)
            converter_path = root / "pipeline.py"
            parser_path = root / "parse_canvas.cjs"
            converter_path.write_bytes(b"converter source")
            parser_path.write_bytes(b"parser source")

            provenance = build_conversion_provenance(
                converter_path=converter_path,
                parser_path=parser_path,
            )

        self.assertEqual(provenance["contractVersion"], 1)
        self.assertEqual(provenance["converterName"], "apps.converter_app.pipeline")
        self.assertEqual(provenance["parserName"], "parse_canvas.cjs")
        self.assertEqual(
            provenance["converterVersion"],
            f"sha256:{hashlib.sha256(b'converter source').hexdigest()}",
        )
        self.assertEqual(
            provenance["parserVersion"],
            f"sha256:{hashlib.sha256(b'parser source').hexdigest()}",
        )
        self.assertEqual(
            provenance["capabilities"],
            list(CURRENT_CONVERSION_CAPABILITIES),
        )

    def test_accepts_versioned_manifest_with_resolvable_alias_targets(self) -> None:
        compatibility = analyze_manifest_compatibility(
            {
                "conversion": {
                    "contractVersion": 1,
                    "converterVersion": "sha256:converter",
                    "parserVersion": "sha256:parser",
                    "capabilities": ["variable-alias-asset-ref-v1"],
                },
                "variables": [
                    {"values": [{"value": {"type": "ALIAS", "aliasId": "1:2"}}]},
                    {"values": [{"value": {"type": "VARIABLE_ALIAS", "id": "1:3"}}]},
                ],
            },
            source_retained=False,
        )

        self.assertEqual(compatibility["status"], "current")
        self.assertEqual(compatibility["producerStatus"], "versioned")
        self.assertEqual(compatibility["issues"], [])
        self.assertEqual(compatibility["recommendedAction"], "none")

    def test_recommends_only_new_job_reconversion_when_source_is_retained(self) -> None:
        compatibility = analyze_manifest_compatibility(
            {
                "schemaVersion": 1,
                "manifestVersion": 1,
                "variables": [
                    {"values": [{"value": {"type": "ALIAS", "resolvedType": "COLOR"}}]},
                    {"values": [{"value": {"type": "VARIABLE_ALIAS"}}]},
                ],
            },
            source_retained=True,
        )

        self.assertEqual(compatibility["status"], "reconversion_recommended")
        self.assertEqual(compatibility["producerStatus"], "unversioned")
        self.assertEqual(
            compatibility["issues"],
            [
                {
                    "code": "variable_alias_target_missing",
                    "count": 2,
                    "detail": (
                        "Typed variable alias records are missing both aliasId and id, "
                        "so their target cannot be resolved from this manifest."
                    ),
                }
            ],
        )
        self.assertEqual(
            compatibility["recommendedAction"],
            "reconvert_to_new_job",
        )

    def test_fails_closed_when_alias_target_is_missing_without_source(self) -> None:
        compatibility = analyze_manifest_compatibility(
            {
                "variables": [
                    {"values": [{"value": {"type": "ALIAS", "resolvedType": "FLOAT"}}]},
                ],
            },
            source_retained=False,
        )

        self.assertEqual(compatibility["status"], "blocked")
        self.assertEqual(compatibility["recommendedAction"], "supply_original_source")

    def test_unversioned_manifest_without_known_defect_is_not_called_current(self) -> None:
        compatibility = analyze_manifest_compatibility(
            {"schemaVersion": 1, "manifestVersion": 1, "variables": []},
            source_retained=True,
        )

        self.assertEqual(compatibility["status"], "unversioned")
        self.assertEqual(compatibility["recommendedAction"], "none")


if __name__ == "__main__":
    unittest.main()
