use resvg::tiny_skia::{Pixmap, Transform};
use resvg::usvg::{Options, Tree};

use crate::{RenderAssets, RenderError, RenderedSvg};

pub fn render_png(rendered: &RenderedSvg, assets: &RenderAssets) -> Result<Vec<u8>, RenderError> {
    let tree = parse_tree(rendered, assets)?;
    let mut pixmap = Pixmap::new(rendered.pixel_width, rendered.pixel_height).ok_or_else(|| {
        RenderError::Png(format!(
            "could not allocate {}x{} RGBA surface",
            rendered.pixel_width, rendered.pixel_height
        ))
    })?;
    resvg::render(&tree, Transform::identity(), &mut pixmap.as_mut());
    pixmap
        .encode_png()
        .map_err(|error| RenderError::Png(error.to_string()))
}

pub fn render_pdf(rendered: &RenderedSvg, assets: &RenderAssets) -> Result<Vec<u8>, RenderError> {
    let tree = parse_tree(rendered, assets)?;
    svg2pdf::to_pdf(
        &tree,
        svg2pdf::ConversionOptions::default(),
        svg2pdf::PageOptions::default(),
    )
    .map_err(|error| RenderError::Pdf(error.to_string()))
}

fn parse_tree(rendered: &RenderedSvg, assets: &RenderAssets) -> Result<Tree, RenderError> {
    let mut options = Options::default();
    options.fontdb_mut().load_system_fonts();
    for font in &assets.font_data {
        options.fontdb_mut().load_font_data(font.clone());
    }
    Tree::from_str(&rendered.svg, &options).map_err(|error| RenderError::Svg(error.to_string()))
}

#[cfg(test)]
mod tests {
    use yrs::Doc;

    use crate::{CanonicalDocument, PageRenderOptions, RenderAssets};

    use super::*;

    fn rendered_scene() -> (RenderedSvg, RenderAssets) {
        let manifest = serde_json::json!({
            "schemaVersion": 1,
            "pages": [{"id":"p", "bounds":{"x":0,"y":0,"w":64,"h":32}, "topLevelIds":["r"]}],
            "nodes": [{
                "id":"r", "pageId":"p", "type":"RECTANGLE", "index":1,
                "x":0,"y":0,"width":64,"height":32,
                "absoluteTransform":{"m00":1,"m01":0,"m02":0,"m10":0,"m11":1,"m12":0},
                "fills":[{"type":"SOLID","color":"rgba(12,34,56,1)"}]
            }],
            "imageMap": {}
        });
        let document = CanonicalDocument::project(Some(manifest), &Doc::new(), 3).unwrap();
        let assets = RenderAssets::default();
        let rendered = document
            .render_svg(&PageRenderOptions::new("p"), &assets)
            .unwrap();
        (rendered, assets)
    }

    #[test]
    fn canonical_svg_rasterizes_to_expected_png_dimensions() {
        let (rendered, assets) = rendered_scene();
        let png = render_png(&rendered, &assets).unwrap();
        assert_eq!(&png[..8], &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]);
        assert_eq!(u32::from_be_bytes(png[16..20].try_into().unwrap()), 64);
        assert_eq!(u32::from_be_bytes(png[20..24].try_into().unwrap()), 32);
        let pixmap = Pixmap::decode_png(&png).unwrap();
        let center = pixmap.pixel(32, 16).unwrap();
        assert_eq!(
            (center.red(), center.green(), center.blue(), center.alpha()),
            (12, 34, 56, 255)
        );
        assert!(png.len() > 100);
    }

    #[test]
    fn canonical_svg_converts_to_vector_pdf() {
        let (rendered, assets) = rendered_scene();
        let pdf = render_pdf(&rendered, &assets).unwrap();
        assert!(pdf.starts_with(b"%PDF-"));
        assert!(pdf.ends_with(b"%%EOF"));
        assert!(pdf.len() > 200);
    }

    #[test]
    fn canonical_text_is_not_dropped_during_rasterization() {
        let manifest = serde_json::json!({
            "schemaVersion": 1,
            "pages": [{"id":"p", "bounds":{"x":772,"y":-598,"w":170,"h":56}, "topLevelIds":["r"]}],
            "nodes": [
                {
                    "id":"r", "pageId":"p", "type":"RECTANGLE", "index":1,
                    "x":772,"y":-598,"width":170,"height":56,"clipsContent":true,
                    "fills":[{"type":"SOLID","color":"rgba(12,34,56,1)"}]
                },
                {
                    "id":"t", "parentId":"r", "pageId":"p", "type":"TEXT", "index":2,
                    "x":788,"y":-581,"width":48,"height":18,"text":"Hi",
                    "fontFamily":"Definitely Missing Font","fontStyle":"Regular","fontSize":16,"lineHeight":18,
                    "textAutoResize":"WIDTH_AND_HEIGHT",
                    "fills":[{"type":"SOLID","color":"rgba(255,255,255,1)"}]
                }
            ],
            "fontStacks": {"Definitely Missing Font":["Definitely Missing Font","sans-serif"]},
            "imageMap": {}
        });
        let document = CanonicalDocument::project(Some(manifest), &Doc::new(), 4).unwrap();
        let assets = RenderAssets::default();
        let rendered = document
            .render_svg(&PageRenderOptions::new("p"), &assets)
            .unwrap();
        let png = render_png(&rendered, &assets).unwrap();
        let pixmap = Pixmap::decode_png(&png).unwrap();
        assert!(pixmap
            .pixels()
            .iter()
            .any(|pixel| pixel.red() > 200 && pixel.green() > 200 && pixel.blue() > 200));
    }
}
