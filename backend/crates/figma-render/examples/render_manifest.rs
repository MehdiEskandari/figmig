use std::env;
use std::error::Error;
use std::fs;
use std::io;
use std::path::Path;

use figma_render::{render_pdf, render_png, CanonicalDocument, PageRenderOptions, RenderAssets};
use yrs::Doc;

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = env::args().skip(1);
    let manifest_path = args.next().ok_or(
        "usage: render_manifest MANIFEST PAGE_ID OUTPUT [NODE_ID,...] [SCALE] [FONT_FILE,...]",
    )?;
    let page_id = args.next().ok_or(
        "usage: render_manifest MANIFEST PAGE_ID OUTPUT [NODE_ID,...] [SCALE] [FONT_FILE,...]",
    )?;
    let output_path = args.next().ok_or(
        "usage: render_manifest MANIFEST PAGE_ID OUTPUT [NODE_ID,...] [SCALE] [FONT_FILE,...]",
    )?;
    let node_ids = args
        .next()
        .map(|value| {
            value
                .split(',')
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_owned)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let scale = args
        .next()
        .map(|value| value.parse::<f64>())
        .transpose()?
        .unwrap_or(1.0);
    let font_files = args
        .next()
        .map(|value| {
            value
                .split(',')
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_owned)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let manifest_text = fs::read_to_string(&manifest_path)?;
    let manifest = figma_domain::manifest::parse_and_validate_manifest(&manifest_text)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    let canonical = CanonicalDocument::project(Some(manifest), &Doc::new(), 0)?;
    let mut options = PageRenderOptions::new(page_id);
    options.node_ids = node_ids;
    options.include_background = options.node_ids.is_empty();
    options.scale = scale;
    let mut assets = RenderAssets::default();
    for font_file in font_files {
        assets.font_data.push(fs::read(font_file)?);
    }
    let rendered = canonical.render_svg(&options, &assets)?;

    let extension = Path::new(&output_path)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let bytes = match extension.as_str() {
        "svg" => rendered.svg.into_bytes(),
        "png" => render_png(&rendered, &assets)?,
        "pdf" => render_pdf(&rendered, &assets)?,
        "json" => canonical.to_json_bytes()?,
        _ => return Err("output extension must be .svg, .png, .pdf, or .json".into()),
    };
    fs::write(output_path, bytes)?;
    Ok(())
}
