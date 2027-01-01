from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from apps.converter_app.pipeline import (
    ensure_browser_manifest_transport,
    write_browser_manifest_transport,
)


class BrowserManifestTransportTests(unittest.TestCase):
    def test_reconstructs_manifest_from_bounded_node_shards(self) -> None:
        manifest = {
            "schemaVersion": 1,
            "pages": [{"id": "page-1", "topLevelIds": ["node-0"]}],
            "nodes": [
                {"id": f"node-{index}", "type": "VECTOR", "path": "M0 0 " * 8}
                for index in range(25)
            ],
            "imageMap": {},
        }
        with tempfile.TemporaryDirectory() as temporary:
            job_dir = Path(temporary)
            index_path = write_browser_manifest_transport(
                manifest,
                job_dir,
                "http://127.0.0.1:8123/jobs/test-job",
                max_shard_bytes=450,
                initial_nodes_per_shard=10,
            )
            index = json.loads(index_path.read_text(encoding="utf-8"))
            self.assertEqual(index["transport"], "figmig-browser-manifest-v1")
            self.assertEqual(index["nodeCount"], len(manifest["nodes"]))
            self.assertGreater(len(index["nodeShards"]), 1)

            reconstructed = dict(index["manifest"])
            reconstructed["nodes"] = []
            for shard_url in index["nodeShards"]:
                shard_path = job_dir / "manifest-nodes" / Path(shard_url).name
                self.assertLessEqual(shard_path.stat().st_size, 450)
                reconstructed["nodes"].extend(
                    json.loads(shard_path.read_text(encoding="utf-8"))
                )
            self.assertEqual(reconstructed, manifest)

    def test_backfills_transport_for_existing_canonical_manifest(self) -> None:
        manifest = {
            "schemaVersion": 1,
            "nodes": [{"id": "node-1", "type": "FRAME"}],
            "imageMap": {},
        }
        with tempfile.TemporaryDirectory() as temporary:
            job_dir = Path(temporary)
            (job_dir / "manifest.json").write_text(
                json.dumps(manifest),
                encoding="utf-8",
            )

            index_path = ensure_browser_manifest_transport(
                job_dir,
                "http://127.0.0.1:8123/jobs/existing-job",
            )
            self.assertTrue(index_path.is_file())
            self.assertEqual(
                ensure_browser_manifest_transport(
                    job_dir,
                    "http://127.0.0.1:8123/jobs/existing-job",
                ),
                index_path,
            )

    def test_backfill_rejects_source_over_technical_limit(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            job_dir = Path(temporary)
            (job_dir / "manifest.json").write_text(
                '{"schemaVersion":1,"nodes":[]}',
                encoding="utf-8",
            )
            with self.assertRaisesRegex(
                ValueError,
                "canonical manifest exceeds browser transport source limit",
            ):
                ensure_browser_manifest_transport(
                    job_dir,
                    "http://127.0.0.1:8123/jobs/existing-job",
                    max_source_bytes=8,
                )


if __name__ == "__main__":
    unittest.main()
