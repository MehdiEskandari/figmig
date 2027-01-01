#!/usr/bin/env python3
from __future__ import annotations

import tempfile
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from figma9 import build_font_face_css, infer_font_weight_from_path, prepare_embedded_fonts


def main() -> None:
    usage = {
        "Montserrat": {"Regular", "Medium", "SemiBold", "Bold"},
        "SF Pro Text": {"Regular", "Semibold"},
        "Varela": {"Regular"},
    }

    with tempfile.TemporaryDirectory(prefix="figma-font-check-") as temp_dir:
        temp_fonts = Path(temp_dir)
        # Same-job exact assets remain authoritative even if the corresponding
        # public local family later disappears from the host font registry.
        (temp_fonts / "SF-Pro-Text-400.otf").write_bytes(b"regular-face")
        (temp_fonts / "SF-Pro-Text-600.otf").write_bytes(b"semibold-face")
        assets, embedded = prepare_embedded_fonts(usage, temp_fonts)

    faces = {
        (asset["family"], int(asset["weight"]), asset["style"])
        for asset in assets
    }
    expected_faces = {
        ("Montserrat", 400, "normal"),
        ("Montserrat", 500, "normal"),
        ("Montserrat", 600, "normal"),
        ("Montserrat", 700, "normal"),
        ("SF Pro Text", 400, "normal"),
        ("SF Pro Text", 600, "normal"),
        ("Varela", 400, "normal"),
    }
    missing = expected_faces - faces
    assert not missing, f"Missing bundled font faces: {sorted(missing)}"
    assert {"Montserrat", "SF Pro Text", "Varela"}.issubset(set(embedded))
    assert infer_font_weight_from_path(Path("SF-Pro-Text-600.otf")) == 600

    css = build_font_face_css(assets)
    for family, weight, style in expected_faces:
        assert f'font-family: "{family}"' in css
        assert f"font-weight: {weight}" in css
        assert f"font-style: {style}" in css

    for license_name in ("OFL-Montserrat.txt", "OFL-Varela.txt"):
        license_text = (ROOT / "apps" / "fonts" / license_name).read_text(encoding="utf-8")
        assert "SIL OPEN FONT LICENSE Version 1.1" in license_text

    print("font embedding check passed")


if __name__ == "__main__":
    main()
