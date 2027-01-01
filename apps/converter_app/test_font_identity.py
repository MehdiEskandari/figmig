from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from figma9 import font_stack_for_family, local_font_search_dirs, prepare_embedded_fonts


class FontIdentityTests(unittest.TestCase):
    def test_sf_mono_fallback_remains_monospaced(self):
        self.assertEqual(font_stack_for_family('SF Mono'), ['SF Mono', 'Menlo', 'Monaco', 'monospace'])

    def test_terminal_font_directory_is_a_bounded_discovery_root(self):
        with patch.object(Path, 'exists', return_value=True):
            self.assertIn(Path('/System/Applications/Utilities/Terminal.app/Contents/Resources/Fonts'), local_font_search_dirs())

    def test_exact_mono_bytes_are_published_without_system_file_flags(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / 'SF-Mono-Regular.otf'
            source.write_bytes(b'exact-mono-font')
            source.chmod(0o444)
            target = root / 'job' / 'fonts'
            target.mkdir(parents=True)
            with patch('figma9.iter_local_font_files', return_value=[source]), patch('shutil.copystat', side_effect=PermissionError('system flags')):
                assets, families = prepare_embedded_fonts({'SF Mono': {'Regular'}}, target)
            self.assertEqual(families, ['SF Mono'])
            self.assertEqual(assets[0]['weight'], 400)
            self.assertEqual((target / 'SF-Mono-400.otf').read_bytes(), b'exact-mono-font')
            self.assertEqual(list(target.glob('*.pending')), [])


if __name__ == '__main__':
    unittest.main()
