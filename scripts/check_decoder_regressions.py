#!/usr/bin/env python3
import json
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PARSER = ROOT / "parse_canvas.cjs"


FIXTURES = (
    {
        "label": "DUXFLIX.fig",
        "source": ROOT / "DUXFLIX.fig",
        "expected": {
            "format": "raw-fig-archive",
            "schemaCodec": "raw-deflate",
            "messageCodec": "raw-deflate",
        },
    },
    {
        "label": "airbnb.fig",
        "source": ROOT / "airbnb.fig",
        "zip_member": "canvas.fig",
        "expected": {
            "format": "raw-fig-archive",
            "schemaCodec": "raw-deflate",
            "messageCodec": "zstd",
        },
    },
    {
        "label": "Digital Health App-1-viewer/canvas.fig",
        "source": ROOT / "Digital Health App-1-viewer" / "canvas.fig",
        "expected": {
            "format": "legacy-canvas",
        },
    },
    {
        "label": "Figma's Variables Design System_Preview (Community).fig",
        "source": ROOT / "Figma's Variables Design System_Preview (Community).fig",
        "zip_member": "canvas.fig",
        "expected": {
            "format": "raw-fig-archive",
            "schemaCodec": "raw-deflate",
            "messageCodec": "zstd",
        },
    },
)


def extract_decoder_input(fixture: dict, work_dir: Path) -> Path:
    source = fixture["source"]
    zip_member = fixture.get("zip_member")
    if not zip_member:
        return source

    target = work_dir / f"{source.stem}-{Path(zip_member).name}"
    with zipfile.ZipFile(source, "r") as archive:
        target.write_bytes(archive.read(zip_member))
    return target


def decode_fixture(node_binary: str, fixture: dict, work_dir: Path) -> dict:
    decoder_input = extract_decoder_input(fixture, work_dir)
    summary_path = work_dir / f"{fixture['source'].stem}-summary.json"
    images_dir = work_dir / f"{fixture['source'].stem}-images"
    preview_path = work_dir / f"{fixture['source'].stem}-preview.bin"

    subprocess.run(
        [
            node_binary,
            str(PARSER),
            str(decoder_input),
            str(summary_path),
            str(images_dir),
            "assets/images",
            str(preview_path),
        ],
        cwd=ROOT,
        check=True,
    )
    return json.loads(summary_path.read_text())


def check_summary(fixture: dict, summary: dict) -> None:
    expected = fixture["expected"]
    header = summary.get("header", {})
    stats = summary.get("stats", {})

    if summary.get("format") != expected["format"]:
        raise AssertionError(
            f"{fixture['label']}: expected format {expected['format']}, got {summary.get('format')}"
        )
    if "schemaCodec" in expected and header.get("schemaCodec") != expected["schemaCodec"]:
        raise AssertionError(
            f"{fixture['label']}: expected schema codec {expected['schemaCodec']}, got {header.get('schemaCodec')}"
        )
    if "messageCodec" in expected and header.get("messageCodec") != expected["messageCodec"]:
        raise AssertionError(
            f"{fixture['label']}: expected message codec {expected['messageCodec']}, got {header.get('messageCodec')}"
        )
    if (stats.get("nodeCount") or 0) <= 0:
        raise AssertionError(f"{fixture['label']}: decoded node count should be positive")
    if (stats.get("pageCount") or 0) <= 0:
        raise AssertionError(f"{fixture['label']}: decoded page count should be positive")

    check_page_background_fields(fixture["label"], summary)

    if fixture["label"] == "Digital Health App-1-viewer/canvas.fig":
        check_style_resolution_fields(summary)
    if fixture["label"] == "Figma's Variables Design System_Preview (Community).fig":
        check_colors_variable_fields(summary)


def check_page_background_fields(label: str, summary: dict) -> None:
    canvas_nodes = {
        node["id"]: node
        for node in summary.get("nodes", [])
        if node.get("type") == "CANVAS" and node.get("id")
    }
    pages = summary.get("pages", [])
    if not any(page.get("backgroundColor") for page in pages):
        raise AssertionError(f"{label}: decoded pages should expose their canvas background color")

    for page in pages:
        canvas = canvas_nodes.get(page.get("id"))
        if not canvas:
            raise AssertionError(f"{label}: page {page.get('id')} should retain its source canvas node")
        if page.get("backgroundColor") != canvas.get("backgroundColor"):
            raise AssertionError(f"{label}: page {page.get('id')} should retain its canvas background color")
        if page.get("backgroundVisible") != canvas.get("backgroundVisible"):
            raise AssertionError(f"{label}: page {page.get('id')} should retain its canvas background visibility")


def check_style_resolution_fields(summary: dict) -> None:
    nodes = {node["id"]: node for node in summary.get("nodes", [])}

    grid_style = nodes.get("1:3")
    expected_grid_style_ref = "354e2f9a66a8233f84186c2909df89b7a4bfa90c@9:1"
    if not grid_style:
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: missing Grid style 1:3")
    if (
        grid_style.get("key") != "354e2f9a66a8233f84186c2909df89b7a4bfa90c"
        or grid_style.get("version") != "9:1"
        or not grid_style.get("layoutGrids")
    ):
        raise AssertionError(
            "Digital Health App-1-viewer/canvas.fig: Grid style should retain its identity and guide payload"
        )
    for consumer_id in ("1:20235", "1:20307", "1:20378"):
        consumer = nodes.get(consumer_id)
        if not consumer:
            raise AssertionError(
                f"Digital Health App-1-viewer/canvas.fig: missing Grid style consumer {consumer_id}"
            )
        if consumer.get("gridStyleRef", {}).get("assetId") != expected_grid_style_ref:
            raise AssertionError(
                f"Digital Health App-1-viewer/canvas.fig: {consumer_id} should expose its grid style reference"
            )
        if consumer.get("layoutGrids") != grid_style.get("layoutGrids"):
            raise AssertionError(
                f"Digital Health App-1-viewer/canvas.fig: {consumer_id} should retain the linked Grid guide payload"
            )

    effect_style = nodes.get("1:120")
    expected_effect_style_ref = "2958836e364503fb3ac26eb882df71ca01d76e9b@8790:936"
    if not effect_style:
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: missing Effect style 1:120")
    if (
        effect_style.get("styleType") != "EFFECT"
        or effect_style.get("key") != "2958836e364503fb3ac26eb882df71ca01d76e9b"
        or effect_style.get("version") != "8790:936"
        or not effect_style.get("effects")
    ):
        raise AssertionError(
            "Digital Health App-1-viewer/canvas.fig: Effect style should retain its identity and effect stack"
        )
    if effect_style.get("isPublishable") is not False or effect_style.get("sourceLibraryKey"):
        raise AssertionError(
            "Digital Health App-1-viewer/canvas.fig: Effect style 1:120 should remain a local unpublished definition"
        )
    if effect_style.get("styleDescription") != (
        "Shadows allow you to add depth and realism to designs by positioning elements on a z-axis."
    ):
        raise AssertionError(
            "Digital Health App-1-viewer/canvas.fig: Effect style 1:120 should retain its description"
        )

    effect_consumer = nodes.get("1:954")
    if not effect_consumer:
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: missing Effect style consumer 1:954")
    if effect_consumer.get("effectStyleRef", {}).get("assetId") != expected_effect_style_ref:
        raise AssertionError(
            "Digital Health App-1-viewer/canvas.fig: 1:954 should expose its Effect style reference"
        )
    if effect_consumer.get("effects") != effect_style.get("effects"):
        raise AssertionError(
            "Digital Health App-1-viewer/canvas.fig: 1:954 should retain the linked Effect stack"
        )

    text_style = nodes.get("1:34")
    expected_text_style_ref = "9714330675e0f1b00fd149d0f8bc0538fb053c5a@7649:605"
    if not text_style:
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: missing Text style 1:34")
    if (
        text_style.get("styleType") != "TEXT"
        or text_style.get("key") != "9714330675e0f1b00fd149d0f8bc0538fb053c5a"
        or text_style.get("version") != "7649:605"
        or text_style.get("fontFamily") != "Inter"
        or text_style.get("fontSize") != 14
        or text_style.get("fontStyle") != "Medium"
        or text_style.get("lineHeight") != 20
    ):
        raise AssertionError(
            "Digital Health App-1-viewer/canvas.fig: Text style should retain its identity and typography payload"
        )
    if text_style.get("isPublishable") is not False or text_style.get("sourceLibraryKey"):
        raise AssertionError(
            "Digital Health App-1-viewer/canvas.fig: Text style 1:34 should remain a local unpublished definition"
        )

    text_consumer = nodes.get("1:70")
    if not text_consumer:
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: missing Text style consumer 1:70")
    if text_consumer.get("textStyleRef", {}).get("assetId") != expected_text_style_ref:
        raise AssertionError(
            "Digital Health App-1-viewer/canvas.fig: 1:70 should expose its Text style reference"
        )
    for field in ("fontFamily", "fontSize", "fontStyle", "fontWeight", "lineHeight", "letterSpacing"):
        if text_consumer.get(field) != text_style.get(field):
            raise AssertionError(
                f"Digital Health App-1-viewer/canvas.fig: 1:70 should retain linked Text style {field}"
            )

    color_style = nodes.get("1:1559")
    expected_color_style_ref = "3ac7ed558cb9313750c554b85843789ecd0b8ea5@3083:332"
    if not color_style:
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: missing Color style 1:1559")
    if (
        color_style.get("styleType") != "FILL"
        or color_style.get("key") != "3ac7ed558cb9313750c554b85843789ecd0b8ea5"
        or color_style.get("version") != "3083:332"
        or not color_style.get("fills")
    ):
        raise AssertionError(
            "Digital Health App-1-viewer/canvas.fig: Color style should retain its identity and paint stack"
        )
    if color_style.get("isPublishable") is not False or color_style.get("sourceLibraryKey"):
        raise AssertionError(
            "Digital Health App-1-viewer/canvas.fig: Color style 1:1559 should remain a local unpublished definition"
        )

    described_color_style = nodes.get("1:149")
    if (
        not described_color_style
        or described_color_style.get("styleType") != "FILL"
        or described_color_style.get("styleDescription") != "getlayers.io"
    ):
        raise AssertionError(
            "Digital Health App-1-viewer/canvas.fig: Color style 1:149 should retain its description"
        )

    button = nodes.get("1:20286")
    if not button:
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: missing button instance 1:20286")
    if button.get("fillStyleRef", {}).get("assetId") != expected_color_style_ref:
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: button instance should expose its fill style reference")

    gauge = nodes.get("1:20241")
    if not gauge:
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: missing gauge instance 1:20241")
    gauge_override = next(
        (entry for entry in gauge.get("instanceOverrides", []) if entry.get("pathKey") == "1076:4189"),
        None,
    )
    if not gauge_override or gauge_override.get("strokeStyleRef", {}).get("assetId") != "3e40785abe1bdb8cf36a41c3affb3101b5c18fb3@3083:190":
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: gauge ring override should retain its black stroke style reference")

    chart = nodes.get("1:20357")
    if not chart:
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: missing chart instance 1:20357")
    chart_override = next(
        (entry for entry in chart.get("instanceOverrides", []) if entry.get("pathKey") == "3292:573463"),
        None,
    )
    if not chart_override or chart_override.get("fillStyleRef", {}).get("assetId") != "c21cdd7a39a9217701bb22907821411f86a482d5@3083:218":
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: chart series override should retain its gray fill style reference")

    detached = nodes.get("1:7195")
    if not detached:
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: missing detached node 1:7195")
    if detached.get("detachedSymbolId") != "9264:576785":
        raise AssertionError("Digital Health App-1-viewer/canvas.fig: detached nodes should expose their detachedSymbolId")


def check_colors_variable_fields(summary: dict) -> None:
    nodes = {node["id"]: node for node in summary.get("nodes", [])}
    grid_style_ids = ("254:4340", "254:4341", "4977:29997")
    for style_id in grid_style_ids:
        grid_style = nodes.get(style_id)
        if (
            not grid_style
            or grid_style.get("styleType") != "GRID"
            or not grid_style.get("layoutGrids")
        ):
            raise AssertionError(
                f"Variables: Grid style {style_id} should retain its guide definition"
            )
    unexpected_grid_style_refs = [
        node.get("id")
        for node in nodes.values()
        if node.get("gridStyleRef")
    ]
    if unexpected_grid_style_refs:
        raise AssertionError(
            "Variables: fixture has no authored grid style consumers; "
            f"decoder must not infer references for {unexpected_grid_style_refs}"
        )

    auto_layout_frame = nodes.get("4957:45892")
    if not auto_layout_frame:
        raise AssertionError("Auto layout: missing reference frame 4957:45892")
    if auto_layout_frame.get("counterAxisAlignItems") != "CENTER":
        raise AssertionError(
            "Auto layout: stackCounterAlignItems should decode as counterAxisAlignItems"
        )

    explicitly_aligned_frame = nodes.get("7:360")
    if not explicitly_aligned_frame:
        raise AssertionError("Auto layout: missing explicitly aligned frame 7:360")
    if explicitly_aligned_frame.get("primaryAxisAlignItems") != "MAX":
        raise AssertionError(
            "Auto layout: stackPrimaryAlignItems should decode as primaryAxisAlignItems"
        )

    aligned_child = nodes.get("510:3471")
    if not aligned_child or aligned_child.get("layoutAlign") != "STRETCH":
        raise AssertionError(
            "Auto layout: stackChildAlignSelf should decode as layoutAlign"
        )

    growing_child = nodes.get("902:4451")
    if not growing_child or growing_child.get("layoutGrow") != 1:
        raise AssertionError(
            "Auto layout: stackChildPrimaryGrow should decode as layoutGrow"
        )

    absolute_child = nodes.get("3190:6670")
    if not absolute_child or absolute_child.get("layoutPositioning") != "ABSOLUTE":
        raise AssertionError(
            "Auto layout: stackPositioning should decode as layoutPositioning"
        )

    wrapped_frame = nodes.get("4948:27261")
    if not wrapped_frame or wrapped_frame.get("layoutWrap") != "WRAP":
        raise AssertionError(
            "Auto layout: stackWrap should decode as layoutWrap"
        )
    if wrapped_frame.get("counterAxisSpacing") != 40:
        raise AssertionError(
            "Auto layout: stackCounterSpacing should decode as counterAxisSpacing"
        )

    dark_wrapper = nodes.get("4965:57498")
    expected_modes = {
        "3148:30": "3160:5",
        "3150:860": "3170:2",
        "4903:4951": "4921:9",
    }
    actual_modes = {
        entry.get("setId"): entry.get("modeId")
        for entry in dark_wrapper.get("variableModeBySet", [])
    } if dark_wrapper else {}
    if actual_modes != expected_modes:
        raise AssertionError(f"Colors: dark wrapper modes were not preserved: {actual_modes}")

    card_panel = nodes.get("3196:16942")
    card_fills = card_panel.get("fills", []) if card_panel else []
    if not card_fills or card_fills[0].get("colorVariableId") != "3160:4563":
        raise AssertionError("Colors: card panel should retain its Container-Surface-Primary binding")

    small_card = nodes.get("4965:57509")
    image_override = next(
        (entry for entry in small_card.get("instanceOverrides", []) if entry.get("pathKey") == "4927:19738"),
        None,
    ) if small_card else None
    image_override_types = [paint.get("type") for paint in image_override.get("fills", [])] if image_override else []
    if image_override_types != ["SOLID", "IMAGE"]:
        raise AssertionError("Colors: small-card override should preserve SOLID then IMAGE paint order")

    divider = nodes.get("4965:55782")
    if not divider or divider.get("type") != "LINE" or divider.get("height") != 0:
        raise AssertionError("Colors: zero-height divider line should remain in the decoded scene")


def main() -> int:
    node_binary = shutil.which("node")
    if not node_binary:
        print("Node.js is required to run decoder regression checks.", file=sys.stderr)
        return 1
    if not PARSER.exists():
        print(f"Missing decoder helper: {PARSER}", file=sys.stderr)
        return 1

    with tempfile.TemporaryDirectory(prefix="figma-viewer-regression-") as tmp_dir:
        work_dir = Path(tmp_dir)
        checked = 0
        for fixture in FIXTURES:
            if "--available" in sys.argv and not fixture["source"].exists():
                print(f"SKIP {fixture['label']} (optional local design)")
                continue
            if not fixture["source"].exists():
                print(f"Missing fixture: {fixture['source']}", file=sys.stderr)
                return 1
            summary = decode_fixture(node_binary, fixture, work_dir)
            check_summary(fixture, summary)
            checked += 1
            print(
                f"{fixture['label']}: ok "
                f"(schema={summary['header'].get('schemaCodec')}, "
                f"message={summary['header'].get('messageCodec')}, "
                f"nodes={summary['stats'].get('nodeCount')})"
            )

    print(f"Decoder fixtures checked: {checked}/{len(FIXTURES)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
