from __future__ import annotations

import importlib.util
import tempfile
import unittest
from pathlib import Path


SCRIPT_PATH = Path(__file__).with_name("import_parity_corpus.py")
SPEC = importlib.util.spec_from_file_location("import_parity_corpus", SCRIPT_PATH)
assert SPEC and SPEC.loader
import_parity_corpus = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(import_parity_corpus)


class ImportParityCorpusTests(unittest.TestCase):
    def test_discovers_fig_files_deterministically(self) -> None:
        with tempfile.TemporaryDirectory(prefix="figmig-corpus-cli-") as temporary:
            root = Path(temporary)
            (root / "B.fig").write_bytes(b"b")
            (root / "a.fig").write_bytes(b"a")
            (root / "ignore.txt").write_text("ignore", encoding="utf-8")
            nested = root / "nested"
            nested.mkdir()
            (nested / "c.fig").write_bytes(b"c")

            self.assertEqual(
                [path.name for path in import_parity_corpus.discover_files(root, False)],
                ["a.fig", "B.fig"],
            )
            self.assertEqual(
                [path.name for path in import_parity_corpus.discover_files(root, True)],
                ["a.fig", "B.fig", "c.fig"],
            )

    def test_refuses_non_loopback_upload_destination_before_network_access(self) -> None:
        with tempfile.TemporaryDirectory(prefix="figmig-corpus-cli-") as temporary:
            source = Path(temporary) / "sample.fig"
            source.write_bytes(b"fig")
            with self.assertRaisesRegex(ValueError, "restricted to a loopback"):
                import_parity_corpus.upload_file(
                    "https://example.com",
                    "secret-admin-token",
                    source,
                )


if __name__ == "__main__":
    unittest.main()
