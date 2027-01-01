use std::collections::{HashMap, HashSet};
use std::fmt::Write;

use serde_json::Value;

use crate::scene::{CanonicalDocument, RenderAssets, RenderedSvg, ResolvedPage};
use crate::RenderError;

pub(crate) fn render_page_svg(
    document: &CanonicalDocument,
    page: &ResolvedPage,
    assets: &RenderAssets,
) -> Result<RenderedSvg, RenderError> {
    let image_map = document
        .manifest()
        .get("imageMap")
        .and_then(Value::as_object)
        .map(|map| {
            map.iter()
                .filter_map(|(key, value)| value.as_str().map(|url| (key.clone(), url.to_owned())))
                .collect()
        })
        .unwrap_or_default();
    let font_stacks = document
        .manifest()
        .get("fontStacks")
        .and_then(Value::as_object)
        .map(|families| {
            families
                .iter()
                .filter_map(|(family, stack)| {
                    stack.as_array().map(|stack| {
                        (
                            family.clone(),
                            stack
                                .iter()
                                .filter_map(Value::as_str)
                                .map(str::to_owned)
                                .collect::<Vec<_>>(),
                        )
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let mut renderer = SvgRenderer::new(page, assets, image_map, font_stacks);
    let body = renderer.render_roots();
    let root_clip_id = "canonical-export-root-clip";
    let background = if page.include_background
        && page.page.get("backgroundVisible").and_then(Value::as_bool) != Some(false)
    {
        page.page
            .get("backgroundColor")
            .and_then(Value::as_str)
            .map(|color| {
                let parsed = parse_color(color);
                format!(
                    "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" fill=\"{}\" fill-opacity=\"{}\"/>",
                    format_number(page.bounds.x),
                    format_number(page.bounds.y),
                    format_number(page.bounds.width),
                    format_number(page.bounds.height),
                    escape_xml(&parsed.css),
                    format_number(parsed.alpha),
                )
            })
            .unwrap_or_default()
    } else {
        String::new()
    };

    let metadata = serde_json::json!({
        "schemaVersion": 1,
        "sourceRevision": page.source_revision,
        "sceneDigest": page.scene_digest,
        "pageId": page.page.get("id").and_then(Value::as_str).unwrap_or_default(),
    });
    let metadata =
        serde_json::to_string(&metadata).map_err(|error| RenderError::Json(error.to_string()))?;
    let safe_font_css = assets
        .font_face_css
        .replace("</style", "<\\/style")
        .replace("<!--", "")
        .replace("-->", "");

    let svg = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" \
width=\"{pixel_width}\" height=\"{pixel_height}\" \
viewBox=\"{x} {y} {width} {height}\" preserveAspectRatio=\"none\" \
data-source-revision=\"{revision}\" data-scene-digest=\"{digest}\">\n\
  <metadata>{metadata}</metadata>\n\
  {style}\n\
  <defs>\n\
    <clipPath id=\"{root_clip_id}\" clipPathUnits=\"userSpaceOnUse\">\n\
      <rect x=\"{x}\" y=\"{y}\" width=\"{width}\" height=\"{height}\"/>\n\
    </clipPath>\n\
    {defs}\n\
  </defs>\n\
  <g clip-path=\"url(#{root_clip_id})\">{background}{body}</g>\n\
</svg>\n",
        pixel_width = page.pixel_width,
        pixel_height = page.pixel_height,
        x = format_number(page.bounds.x),
        y = format_number(page.bounds.y),
        width = format_number(page.bounds.width),
        height = format_number(page.bounds.height),
        revision = page.source_revision,
        digest = page.scene_digest,
        metadata = escape_xml(&metadata),
        style = if safe_font_css.trim().is_empty() {
            String::new()
        } else {
            format!("<style>{safe_font_css}</style>")
        },
        root_clip_id = root_clip_id,
        defs = renderer.defs,
        background = background,
        body = body,
    );

    Ok(RenderedSvg {
        svg,
        bounds: page.bounds,
        pixel_width: page.pixel_width,
        pixel_height: page.pixel_height,
        source_revision: page.source_revision,
        scene_digest: page.scene_digest.clone(),
    })
}

struct SvgRenderer<'a> {
    assets: &'a RenderAssets,
    image_map: HashMap<String, String>,
    font_stacks: HashMap<String, Vec<String>>,
    nodes: HashMap<String, Value>,
    children: HashMap<String, Vec<String>>,
    roots: Vec<String>,
    defs: String,
    next_id: u64,
}

impl<'a> SvgRenderer<'a> {
    fn new(
        page: &ResolvedPage,
        assets: &'a RenderAssets,
        image_map: HashMap<String, String>,
        font_stacks: HashMap<String, Vec<String>>,
    ) -> Self {
        let nodes: HashMap<String, Value> = page
            .nodes
            .iter()
            .filter_map(|node| {
                node.get("id")
                    .and_then(Value::as_str)
                    .map(|id| (id.to_owned(), node.clone()))
            })
            .collect();
        let mut children: HashMap<String, Vec<String>> = HashMap::new();
        for (id, node) in &nodes {
            if let Some(parent_id) = node.get("parentId").and_then(Value::as_str) {
                if nodes.contains_key(parent_id) {
                    children
                        .entry(parent_id.to_owned())
                        .or_default()
                        .push(id.clone());
                }
            }
        }
        for ids in children.values_mut() {
            ids.sort_by(|left, right| {
                node_sort_key(nodes.get(left)).cmp(&node_sort_key(nodes.get(right)))
            });
        }
        Self {
            assets,
            image_map,
            font_stacks,
            nodes,
            children,
            roots: page.roots.clone(),
            defs: String::new(),
            next_id: 0,
        }
    }

    fn render_roots(&mut self) -> String {
        let mut visiting = HashSet::new();
        let roots = self.roots.clone();
        roots
            .iter()
            .map(|root| self.render_node(root, &mut visiting))
            .collect()
    }

    fn render_node(&mut self, node_id: &str, visiting: &mut HashSet<String>) -> String {
        if !visiting.insert(node_id.to_owned()) {
            return String::new();
        }
        let Some(node) = self.nodes.get(node_id).cloned() else {
            visiting.remove(node_id);
            return String::new();
        };
        if node.get("visible").and_then(Value::as_bool) == Some(false)
            || node.get("isSoftDeleted").and_then(Value::as_bool) == Some(true)
            || number(&node, "opacity").is_some_and(|opacity| opacity <= 0.0)
        {
            visiting.remove(node_id);
            return String::new();
        }

        let own_visual = self.render_node_visual(&node);
        let child_ids = self.children.get(node_id).cloned().unwrap_or_default();
        let mut child_visual: String = child_ids
            .iter()
            .map(|child_id| self.render_node(child_id, visiting))
            .collect();
        if node.get("clipsContent").and_then(Value::as_bool) == Some(true)
            && !child_visual.is_empty()
        {
            let clip_id = self.unique_id(&format!("clip-{node_id}"));
            let clip_shape = self.absolute_clip_geometry(&node);
            if !clip_shape.is_empty() {
                let _ = write!(
                    self.defs,
                    "<clipPath id=\"{}\" clipPathUnits=\"userSpaceOnUse\">{}</clipPath>",
                    clip_id, clip_shape
                );
                child_visual = format!("<g clip-path=\"url(#{clip_id})\">{child_visual}</g>");
            }
        }

        let opacity = clamp_unit(number(&node, "opacity").unwrap_or(1.0));
        let blend_mode = node
            .get("blendMode")
            .and_then(Value::as_str)
            .and_then(css_blend_mode)
            .map(|mode| format!(" style=\"mix-blend-mode:{mode}\""))
            .unwrap_or_default();
        let filter = self.effect_filter(&node);
        visiting.remove(node_id);
        if own_visual.is_empty() && child_visual.is_empty() {
            return String::new();
        }
        format!(
            "<g data-node-id=\"{}\" data-node-name=\"{}\" opacity=\"{}\"{}{}>{}{}</g>",
            escape_xml(node_id),
            escape_xml(node.get("name").and_then(Value::as_str).unwrap_or_default()),
            format_number(opacity),
            blend_mode,
            filter,
            own_visual,
            child_visual,
        )
    }

    fn render_node_visual(&mut self, node: &Value) -> String {
        if node.get("type").and_then(Value::as_str) == Some("TEXT") {
            return self.render_text(node);
        }
        let mut local = String::new();
        let include_frame_background = node.get("type").and_then(Value::as_str) != Some("FRAME")
            || node.get("backgroundVisible").and_then(Value::as_bool) != Some(false);
        if let Some(fills) = node
            .get("fills")
            .and_then(Value::as_array)
            .filter(|_| include_frame_background)
        {
            for paint in fills.iter().filter(|paint| paint_visible(paint)) {
                if paint.get("type").and_then(Value::as_str) == Some("IMAGE") {
                    local.push_str(&self.render_image_paint(node, paint));
                } else if let Some(style) = self.paint_style(paint, "fill") {
                    let attrs = format!(
                        "fill=\"{}\" fill-opacity=\"{}\"{}",
                        escape_xml(&style.value),
                        format_number(style.opacity),
                        style.blend_attr,
                    );
                    local.push_str(&self.geometry(node, &attrs, "vectorPaths"));
                }
            }
        }

        if let Some(strokes) = node.get("strokes").and_then(Value::as_array) {
            for paint in strokes.iter().filter(|paint| paint_visible(paint)) {
                let Some(style) = self.paint_style(paint, "stroke") else {
                    continue;
                };
                let stroke_paths = node
                    .get("strokeVectorPaths")
                    .and_then(Value::as_array)
                    .filter(|paths| !paths.is_empty());
                if stroke_paths.is_some() {
                    let attrs = format!(
                        "fill=\"{}\" fill-opacity=\"{}\"{}",
                        escape_xml(&style.value),
                        format_number(style.opacity),
                        style.blend_attr,
                    );
                    local.push_str(&self.geometry(node, &attrs, "strokeVectorPaths"));
                    continue;
                }
                let width = number(node, "strokeWeight").unwrap_or(1.0).max(0.0);
                if width <= 0.0 {
                    continue;
                }
                let join = match node.get("strokeJoin").and_then(Value::as_str) {
                    Some("ROUND") => "round",
                    Some("BEVEL") => "bevel",
                    _ => "miter",
                };
                let cap = match node.get("strokeCap").and_then(Value::as_str) {
                    Some("ROUND") => "round",
                    Some("SQUARE") => "square",
                    _ => "butt",
                };
                let dash = dash_array(node)
                    .map(|value| format!(" stroke-dasharray=\"{value}\""))
                    .unwrap_or_default();
                let attrs = format!(
                    "fill=\"none\" stroke=\"{}\" stroke-opacity=\"{}\" stroke-width=\"{}\" stroke-linejoin=\"{}\" stroke-linecap=\"{}\"{}{}",
                    escape_xml(&style.value),
                    format_number(style.opacity),
                    format_number(width),
                    join,
                    cap,
                    dash,
                    style.blend_attr,
                );
                local.push_str(&self.geometry(node, &attrs, "vectorPaths"));
            }
        }

        if local.is_empty() {
            return local;
        }
        let geometry_scale = geometry_scale(node);
        let scaled = if geometry_scale == (1.0, 1.0) {
            local
        } else {
            format!(
                "<g transform=\"scale({} {})\">{local}</g>",
                format_number(geometry_scale.0),
                format_number(geometry_scale.1),
            )
        };
        format!("<g transform=\"{}\">{scaled}</g>", node_transform(node))
    }

    fn render_text(&mut self, node: &Value) -> String {
        let raw = node
            .get("text")
            .or_else(|| node.get("characters"))
            .or_else(|| node.get("content"))
            .and_then(Value::as_str)
            .unwrap_or_default();
        if raw.is_empty() {
            return String::new();
        }
        let text = apply_text_case(raw, node.get("textCase").and_then(Value::as_str));
        let lines: Vec<&str> = text.split('\n').collect();
        let font_size = number(node, "fontSize").unwrap_or(14.0).max(1.0);
        let line_height = line_height(node, font_size);
        let width = local_dimension(node, "width", "localWidth").max(0.01);
        let height = local_dimension(node, "height", "localHeight").max(0.01);
        let horizontal = node
            .get("textAlignHorizontal")
            .and_then(Value::as_str)
            .unwrap_or("LEFT");
        let (x, anchor) = match horizontal {
            "CENTER" => (width * 0.5, "middle"),
            "RIGHT" => (width, "end"),
            _ => (0.0, "start"),
        };
        let text_block_height = line_height * lines.len().max(1) as f64;
        let vertical_offset = match node.get("textAlignVertical").and_then(Value::as_str) {
            Some("CENTER") => ((height - text_block_height) * 0.5).max(0.0),
            Some("BOTTOM") => (height - text_block_height).max(0.0),
            _ => 0.0,
        };
        let decoded_baseline = number(node, "textLineBaselineY")
            .filter(|value| *value >= 0.0 && *value <= height + line_height);
        let baseline =
            decoded_baseline.unwrap_or((line_height - font_size) * 0.5 + font_size * 0.8);
        let y = vertical_offset + baseline;
        let family = node
            .get("fontFamily")
            .and_then(Value::as_str)
            .unwrap_or("Inter");
        let family_list = css_font_family_list(family, self.font_stacks.get(family));
        let style_name = node
            .get("fontStyle")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let font_style = if style_name.to_ascii_lowercase().contains("italic")
            || style_name.to_ascii_lowercase().contains("oblique")
        {
            "italic"
        } else {
            "normal"
        };
        let font_weight = number(node, "fontWeight")
            .map(|value| value.round() as u16)
            .unwrap_or_else(|| font_weight_from_style(style_name));
        let letter_spacing = letter_spacing(node, font_size);
        let direction = text_direction(&text);
        let decoration = match node.get("textDecoration").and_then(Value::as_str) {
            Some("UNDERLINE") => "underline",
            Some("STRIKETHROUGH") => "line-through",
            _ => "none",
        };
        let paint = node
            .get("fills")
            .and_then(Value::as_array)
            .and_then(|fills| fills.iter().find(|paint| paint_visible(paint)));
        let style = paint
            .and_then(|paint| self.paint_style(paint, "text"))
            .unwrap_or(PaintStyle {
                value: "rgb(0,0,0)".to_owned(),
                opacity: 1.0,
                blend_attr: String::new(),
            });
        let mut content = String::new();
        for (index, line) in lines.iter().enumerate() {
            if index == 0 {
                content.push_str(&escape_xml(if line.is_empty() { " " } else { line }));
            } else {
                let _ = write!(
                    content,
                    "<tspan x=\"{}\" dy=\"{}\">{}</tspan>",
                    format_number(x),
                    format_number(line_height),
                    escape_xml(if line.is_empty() { " " } else { line }),
                );
            }
        }
        let text_markup = format!(
            "<text x=\"{}\" y=\"{}\" fill=\"{}\" fill-opacity=\"{}\" font-family=\"{}\" font-size=\"{}\" font-weight=\"{}\" font-style=\"{}\" letter-spacing=\"{}\" text-anchor=\"{}\" direction=\"{}\" unicode-bidi=\"plaintext\" text-decoration=\"{}\" text-rendering=\"geometricPrecision\" font-kerning=\"normal\" xml:space=\"preserve\"{}>{}</text>",
            format_number(x),
            format_number(y),
            escape_xml(&style.value),
            format_number(style.opacity),
            escape_xml(&family_list),
            format_number(font_size),
            font_weight,
            font_style,
            format_number(letter_spacing),
            anchor,
            direction,
            decoration,
            style.blend_attr,
            content,
        );
        let should_clip =
            node.get("textAutoResize").and_then(Value::as_str) != Some("WIDTH_AND_HEIGHT");
        let local = if should_clip {
            let clip_id = self.unique_id("text-clip");
            let _ = write!(
                self.defs,
                "<clipPath id=\"{}\"><rect x=\"0\" y=\"0\" width=\"{}\" height=\"{}\"/></clipPath>",
                clip_id,
                format_number(width),
                format_number(height),
            );
            format!("<g clip-path=\"url(#{clip_id})\">{text_markup}</g>")
        } else {
            text_markup
        };
        format!("<g transform=\"{}\">{local}</g>", node_transform(node))
    }

    fn render_image_paint(&mut self, node: &Value, paint: &Value) -> String {
        let image_ref = paint
            .get("imageRef")
            .or_else(|| paint.get("imageHash"))
            .and_then(Value::as_str)
            .unwrap_or_default();
        if image_ref.is_empty() {
            return String::new();
        }
        let href = self
            .assets
            .image_data_uris
            .get(image_ref)
            .or_else(|| self.image_map.get(image_ref))
            .cloned();
        let Some(href) = href else {
            return String::new();
        };
        let width = geometry_dimension(node, "width", "localWidth", "vectorViewWidth").max(0.01);
        let height =
            geometry_dimension(node, "height", "localHeight", "vectorViewHeight").max(0.01);
        let clip_id = self.unique_id("image-clip");
        let clip_geometry = self.geometry(node, "fill=\"white\"", "vectorPaths");
        let _ = write!(
            self.defs,
            "<clipPath id=\"{}\">{}</clipPath>",
            clip_id, clip_geometry
        );
        let mode = paint
            .get("imageScaleMode")
            .or_else(|| paint.get("scaleMode"))
            .and_then(Value::as_str)
            .unwrap_or("FILL");
        let opacity = clamp_unit(number(paint, "opacity").unwrap_or(1.0));
        let blend = paint
            .get("blendMode")
            .and_then(Value::as_str)
            .and_then(css_blend_mode)
            .map(|mode| format!(" style=\"mix-blend-mode:{mode}\""))
            .unwrap_or_default();
        let local = if mode == "TILE" {
            let scale = number(paint, "scale").unwrap_or(1.0).max(0.05);
            let tile_width = number(paint, "originalImageWidth").unwrap_or(width) * scale;
            let tile_height = number(paint, "originalImageHeight").unwrap_or(height) * scale;
            let pattern_id = self.unique_id("image-pattern");
            let _ = write!(
                self.defs,
                "<pattern id=\"{}\" patternUnits=\"userSpaceOnUse\" width=\"{}\" height=\"{}\"><image href=\"{}\" x=\"0\" y=\"0\" width=\"{}\" height=\"{}\" preserveAspectRatio=\"none\"/></pattern>",
                pattern_id,
                format_number(tile_width),
                format_number(tile_height),
                escape_xml(&href),
                format_number(tile_width),
                format_number(tile_height),
            );
            self.geometry(
                node,
                &format!(
                    "fill=\"url(#{pattern_id})\" opacity=\"{}\"{}",
                    format_number(opacity),
                    blend,
                ),
                "vectorPaths",
            )
        } else {
            let (x, y, draw_width, draw_height) = if matches!(mode, "STRETCH" | "CROP") {
                stretch_image_rect(paint, width, height)
            } else {
                (0.0, 0.0, width, height)
            };
            let preserve = match mode {
                "STRETCH" | "CROP" => "none",
                "FIT" => "xMidYMid meet",
                _ => "xMidYMid slice",
            };
            format!(
                "<image href=\"{}\" x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" preserveAspectRatio=\"{}\" clip-path=\"url(#{})\" opacity=\"{}\"{}/>",
                escape_xml(&href),
                format_number(x),
                format_number(y),
                format_number(draw_width),
                format_number(draw_height),
                preserve,
                clip_id,
                format_number(opacity),
                blend,
            )
        };
        let geometry_scale = geometry_scale(node);
        let local = if geometry_scale == (1.0, 1.0) {
            local
        } else {
            format!(
                "<g transform=\"scale({} {})\">{local}</g>",
                format_number(geometry_scale.0),
                format_number(geometry_scale.1),
            )
        };
        format!("<g transform=\"{}\">{local}</g>", node_transform(node))
    }

    fn paint_style(&mut self, paint: &Value, scope: &str) -> Option<PaintStyle> {
        let paint_type = paint.get("type").and_then(Value::as_str)?;
        let opacity = clamp_unit(number(paint, "opacity").unwrap_or(1.0));
        let blend_attr = paint
            .get("blendMode")
            .and_then(Value::as_str)
            .and_then(css_blend_mode)
            .map(|mode| format!(" style=\"mix-blend-mode:{mode}\""))
            .unwrap_or_default();
        match paint_type {
            "SOLID" => {
                let color = parse_color(paint.get("color").and_then(Value::as_str)?);
                Some(PaintStyle {
                    value: color.css,
                    opacity: opacity * color.alpha,
                    blend_attr,
                })
            }
            "GRADIENT_LINEAR" => {
                let gradient_id = self.unique_id(&format!("{scope}-linear-gradient"));
                let (x1, y1, x2, y2) = linear_gradient_points(paint);
                let stops = gradient_stops(paint);
                let _ = write!(
                    self.defs,
                    "<linearGradient id=\"{}\" gradientUnits=\"objectBoundingBox\" x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\">{}</linearGradient>",
                    gradient_id,
                    format_number(x1),
                    format_number(y1),
                    format_number(x2),
                    format_number(y2),
                    stops,
                );
                Some(PaintStyle {
                    value: format!("url(#{gradient_id})"),
                    opacity,
                    blend_attr,
                })
            }
            "GRADIENT_RADIAL" | "GRADIENT_DIAMOND" | "GRADIENT_ANGULAR" => {
                let gradient_id = self.unique_id(&format!("{scope}-radial-gradient"));
                let radial = radial_gradient(paint);
                let transform = radial
                    .transform
                    .as_deref()
                    .map(|value| format!(" gradientTransform=\"{}\"", escape_xml(value)))
                    .unwrap_or_default();
                let stops = gradient_stops(paint);
                let _ = write!(
                    self.defs,
                    "<radialGradient id=\"{}\" gradientUnits=\"objectBoundingBox\" cx=\"{}\" cy=\"{}\" r=\"{}\"{}>{}</radialGradient>",
                    gradient_id,
                    format_number(radial.cx),
                    format_number(radial.cy),
                    format_number(radial.radius),
                    transform,
                    stops,
                );
                Some(PaintStyle {
                    value: format!("url(#{gradient_id})"),
                    opacity,
                    blend_attr,
                })
            }
            _ => None,
        }
    }

    fn geometry(&self, node: &Value, attrs: &str, path_key: &str) -> String {
        if let Some(paths) = node.get(path_key).and_then(Value::as_array) {
            let markup: String = paths
                .iter()
                .filter_map(|path| {
                    let data = path.get("svgPath").and_then(Value::as_str)?;
                    let fill_rule =
                        if path.get("windingRule").and_then(Value::as_str) == Some("ODD") {
                            "evenodd"
                        } else {
                            "nonzero"
                        };
                    Some(format!(
                        "<path d=\"{}\" fill-rule=\"{}\" {}/>",
                        escape_xml(data),
                        fill_rule,
                        attrs,
                    ))
                })
                .collect();
            if !markup.is_empty() {
                return markup;
            }
        }

        let width = geometry_dimension(node, "width", "localWidth", "vectorViewWidth").max(0.01);
        let height =
            geometry_dimension(node, "height", "localHeight", "vectorViewHeight").max(0.01);
        match node.get("type").and_then(Value::as_str).unwrap_or_default() {
            "ELLIPSE" => format!(
                "<ellipse cx=\"{}\" cy=\"{}\" rx=\"{}\" ry=\"{}\" {}/>",
                format_number(width * 0.5),
                format_number(height * 0.5),
                format_number(width * 0.5),
                format_number(height * 0.5),
                attrs,
            ),
            "LINE" => format!(
                "<line x1=\"0\" y1=\"0\" x2=\"{}\" y2=\"{}\" {}/>",
                format_number(width),
                format_number(height),
                attrs,
            ),
            _ => {
                let radii = corner_radii(node, width, height);
                if radii
                    .iter()
                    .all(|radius| (*radius - radii[0]).abs() < 0.001)
                {
                    format!(
                        "<rect x=\"0\" y=\"0\" width=\"{}\" height=\"{}\" rx=\"{}\" ry=\"{}\" {}/>",
                        format_number(width),
                        format_number(height),
                        format_number(radii[0]),
                        format_number(radii[0]),
                        attrs,
                    )
                } else {
                    format!(
                        "<path d=\"{}\" {}/>",
                        rounded_rect_path(width, height, radii),
                        attrs,
                    )
                }
            }
        }
    }

    fn absolute_clip_geometry(&self, node: &Value) -> String {
        let geometry_scale = geometry_scale(node);
        let transform = if geometry_scale == (1.0, 1.0) {
            node_transform(node)
        } else {
            format!(
                "{} scale({} {})",
                node_transform(node),
                format_number(geometry_scale.0),
                format_number(geometry_scale.1),
            )
        };
        self.geometry(
            node,
            &format!("fill=\"white\" transform=\"{}\"", escape_xml(&transform)),
            "vectorPaths",
        )
    }

    fn effect_filter(&mut self, node: &Value) -> String {
        let Some(effects) = node.get("effects").and_then(Value::as_array) else {
            return String::new();
        };
        let visible: Vec<&Value> = effects
            .iter()
            .filter(|effect| effect.get("visible").and_then(Value::as_bool) != Some(false))
            .collect();
        if visible.is_empty() {
            return String::new();
        }
        let filter_id = self.unique_id("effect-filter");
        let mut primitives = String::new();
        let mut merge_nodes = String::new();
        let mut shadow_index = 0usize;
        let mut layer_blur = None;
        for effect in visible {
            match effect
                .get("type")
                .and_then(Value::as_str)
                .unwrap_or_default()
            {
                "DROP_SHADOW" => {
                    let radius = number(effect, "radius").unwrap_or(0.0).max(0.0) * 0.5;
                    let spread = number(effect, "spread").unwrap_or(0.0).max(0.0);
                    let offset = effect.get("offset").and_then(Value::as_object);
                    let dx = offset
                        .and_then(|value| value.get("x"))
                        .and_then(Value::as_f64)
                        .unwrap_or(0.0);
                    let dy = offset
                        .and_then(|value| value.get("y"))
                        .and_then(Value::as_f64)
                        .unwrap_or(0.0);
                    let color = parse_color(
                        effect
                            .get("color")
                            .and_then(Value::as_str)
                            .unwrap_or("rgba(0,0,0,0.25)"),
                    );
                    let input = if spread > 0.0 {
                        let _ = write!(
                            primitives,
                            "<feMorphology in=\"SourceAlpha\" operator=\"dilate\" radius=\"{}\" result=\"spread{}\"/>",
                            format_number(spread),
                            shadow_index,
                        );
                        format!("spread{shadow_index}")
                    } else {
                        "SourceAlpha".to_owned()
                    };
                    let _ = write!(
                        primitives,
                        "<feGaussianBlur in=\"{}\" stdDeviation=\"{}\" result=\"blur{}\"/><feOffset in=\"blur{}\" dx=\"{}\" dy=\"{}\" result=\"offset{}\"/><feFlood flood-color=\"{}\" flood-opacity=\"{}\" result=\"color{}\"/><feComposite in=\"color{}\" in2=\"offset{}\" operator=\"in\" result=\"shadow{}\"/>",
                        input,
                        format_number(radius),
                        shadow_index,
                        shadow_index,
                        format_number(dx),
                        format_number(dy),
                        shadow_index,
                        escape_xml(&color.css),
                        format_number(color.alpha),
                        shadow_index,
                        shadow_index,
                        shadow_index,
                        shadow_index,
                    );
                    let _ = write!(merge_nodes, "<feMergeNode in=\"shadow{}\"/>", shadow_index);
                    shadow_index += 1;
                }
                "LAYER_BLUR" | "FOREGROUND_BLUR" => {
                    layer_blur = Some(number(effect, "radius").unwrap_or(0.0).max(0.0) * 0.5);
                }
                _ => {}
            }
        }
        if let Some(radius) = layer_blur.filter(|radius| *radius > 0.0) {
            let _ = write!(
                primitives,
                "<feGaussianBlur in=\"SourceGraphic\" stdDeviation=\"{}\" result=\"layerBlur\"/>",
                format_number(radius),
            );
            merge_nodes.push_str("<feMergeNode in=\"layerBlur\"/>");
        } else {
            merge_nodes.push_str("<feMergeNode in=\"SourceGraphic\"/>");
        }
        if shadow_index == 0 && layer_blur.is_none() {
            return String::new();
        }
        let _ = write!(
            self.defs,
            "<filter id=\"{}\" x=\"-100%\" y=\"-100%\" width=\"300%\" height=\"300%\" color-interpolation-filters=\"sRGB\">{}<feMerge>{}</feMerge></filter>",
            filter_id,
            primitives,
            merge_nodes,
        );
        format!(" filter=\"url(#{filter_id})\"")
    }

    fn unique_id(&mut self, prefix: &str) -> String {
        self.next_id += 1;
        format!("{}-{}", sanitize_id(prefix), self.next_id)
    }
}

struct PaintStyle {
    value: String,
    opacity: f64,
    blend_attr: String,
}

struct CssColor {
    css: String,
    alpha: f64,
}

struct RadialGradient {
    cx: f64,
    cy: f64,
    radius: f64,
    transform: Option<String>,
}

fn paint_visible(paint: &&Value) -> bool {
    paint.get("visible").and_then(Value::as_bool) != Some(false)
        && paint.get("opacity").and_then(Value::as_f64).unwrap_or(1.0) > 0.0
}

fn node_sort_key(node: Option<&Value>) -> (i64, String) {
    node.map_or((i64::MAX, String::new()), |node| {
        (
            node.get("index")
                .and_then(Value::as_i64)
                .unwrap_or(i64::MAX),
            node.get("id")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
        )
    })
}

fn number(value: &Value, key: &str) -> Option<f64> {
    value.get(key).and_then(Value::as_f64)
}

fn local_dimension(node: &Value, primary: &str, fallback: &str) -> f64 {
    number(node, fallback)
        .or_else(|| number(node, primary))
        .unwrap_or(1.0)
}

fn geometry_dimension(node: &Value, primary: &str, fallback: &str, view: &str) -> f64 {
    number(node, view)
        .filter(|value| *value > 0.0)
        .unwrap_or_else(|| local_dimension(node, primary, fallback))
}

fn geometry_scale(node: &Value) -> (f64, f64) {
    let width = local_dimension(node, "width", "localWidth").max(0.01);
    let height = local_dimension(node, "height", "localHeight").max(0.01);
    let view_width = geometry_dimension(node, "width", "localWidth", "vectorViewWidth").max(0.01);
    let view_height =
        geometry_dimension(node, "height", "localHeight", "vectorViewHeight").max(0.01);
    (width / view_width, height / view_height)
}

fn node_transform(node: &Value) -> String {
    if let Some(matrix) = node.get("absoluteTransform").and_then(Value::as_object) {
        let m00 = matrix.get("m00").and_then(Value::as_f64).unwrap_or(1.0);
        let m01 = matrix.get("m01").and_then(Value::as_f64).unwrap_or(0.0);
        let m02 = matrix.get("m02").and_then(Value::as_f64).unwrap_or(0.0);
        let m10 = matrix.get("m10").and_then(Value::as_f64).unwrap_or(0.0);
        let m11 = matrix.get("m11").and_then(Value::as_f64).unwrap_or(1.0);
        let m12 = matrix.get("m12").and_then(Value::as_f64).unwrap_or(0.0);
        return format!(
            "matrix({} {} {} {} {} {})",
            format_number(m00),
            format_number(m10),
            format_number(m01),
            format_number(m11),
            format_number(m02),
            format_number(m12),
        );
    }
    let x = number(node, "x").unwrap_or(0.0);
    let y = number(node, "y").unwrap_or(0.0);
    let rotation = number(node, "rotation").unwrap_or(0.0);
    if rotation.abs() > 0.001 {
        format!(
            "translate({} {}) rotate({})",
            format_number(x),
            format_number(y),
            format_number(-rotation),
        )
    } else {
        format!("translate({} {})", format_number(x), format_number(y))
    }
}

fn corner_radii(node: &Value, width: f64, height: f64) -> [f64; 4] {
    let limit = width.min(height) * 0.5;
    if let Some(radii) = node.get("cornerRadii").and_then(Value::as_object) {
        return [
            radii
                .get("topLeft")
                .and_then(Value::as_f64)
                .unwrap_or(0.0)
                .clamp(0.0, limit),
            radii
                .get("topRight")
                .and_then(Value::as_f64)
                .unwrap_or(0.0)
                .clamp(0.0, limit),
            radii
                .get("bottomRight")
                .and_then(Value::as_f64)
                .unwrap_or(0.0)
                .clamp(0.0, limit),
            radii
                .get("bottomLeft")
                .and_then(Value::as_f64)
                .unwrap_or(0.0)
                .clamp(0.0, limit),
        ];
    }
    let radius = number(node, "cornerRadius")
        .unwrap_or(0.0)
        .clamp(0.0, limit);
    [radius; 4]
}

fn rounded_rect_path(width: f64, height: f64, radii: [f64; 4]) -> String {
    let [tl, tr, br, bl] = radii;
    format!(
        "M {} 0 H {} Q {} 0 {} {} V {} Q {} {} {} {} H {} Q 0 {} 0 {} V {} Q 0 0 {} 0 Z",
        format_number(tl),
        format_number(width - tr),
        format_number(width),
        format_number(width),
        format_number(tr),
        format_number(height - br),
        format_number(width),
        format_number(height),
        format_number(width - br),
        format_number(height),
        format_number(bl),
        format_number(height),
        format_number(height - bl),
        format_number(tl),
        format_number(tl),
    )
}

fn dash_array(node: &Value) -> Option<String> {
    node.get("strokeDashes")
        .or_else(|| node.get("dashPattern"))
        .and_then(Value::as_array)
        .map(|values| {
            values
                .iter()
                .filter_map(Value::as_f64)
                .filter(|value| *value >= 0.0)
                .map(format_number)
                .collect::<Vec<_>>()
                .join(" ")
        })
        .filter(|value| !value.is_empty())
}

fn stretch_image_rect(paint: &Value, width: f64, height: f64) -> (f64, f64, f64, f64) {
    let transform = paint.get("transform").and_then(Value::as_object);
    let scale_x = transform
        .and_then(|matrix| matrix.get("m00"))
        .and_then(Value::as_f64)
        .map(f64::abs)
        .filter(|value| *value > 0.0001)
        .unwrap_or(1.0);
    let scale_y = transform
        .and_then(|matrix| matrix.get("m11"))
        .and_then(Value::as_f64)
        .map(f64::abs)
        .filter(|value| *value > 0.0001)
        .unwrap_or(1.0);
    let offset_x = transform
        .and_then(|matrix| matrix.get("m02"))
        .and_then(Value::as_f64)
        .unwrap_or(0.0);
    let offset_y = transform
        .and_then(|matrix| matrix.get("m12"))
        .and_then(Value::as_f64)
        .unwrap_or(0.0);
    (
        -((offset_x * width) / scale_x),
        -((offset_y * height) / scale_y),
        width / scale_x,
        height / scale_y,
    )
}

fn matrix_from_paint(paint: &Value) -> [f64; 6] {
    let matrix = paint.get("transform").and_then(Value::as_object);
    [
        matrix
            .and_then(|v| v.get("m00"))
            .and_then(Value::as_f64)
            .unwrap_or(1.0),
        matrix
            .and_then(|v| v.get("m01"))
            .and_then(Value::as_f64)
            .unwrap_or(0.0),
        matrix
            .and_then(|v| v.get("m02"))
            .and_then(Value::as_f64)
            .unwrap_or(0.0),
        matrix
            .and_then(|v| v.get("m10"))
            .and_then(Value::as_f64)
            .unwrap_or(0.0),
        matrix
            .and_then(|v| v.get("m11"))
            .and_then(Value::as_f64)
            .unwrap_or(1.0),
        matrix
            .and_then(|v| v.get("m12"))
            .and_then(Value::as_f64)
            .unwrap_or(0.0),
    ]
}

fn inverse_matrix(matrix: [f64; 6]) -> Option<[f64; 6]> {
    let [m00, m01, m02, m10, m11, m12] = matrix;
    let determinant = m00 * m11 - m01 * m10;
    if !determinant.is_finite() || determinant.abs() < 0.000_001 {
        return None;
    }
    let inv = 1.0 / determinant;
    let a = m11 * inv;
    let b = -m01 * inv;
    let d = -m10 * inv;
    let e = m00 * inv;
    Some([a, b, -(a * m02 + b * m12), d, e, -(d * m02 + e * m12)])
}

fn transform_point(matrix: [f64; 6], x: f64, y: f64) -> (f64, f64) {
    let [m00, m01, m02, m10, m11, m12] = matrix;
    (m00 * x + m01 * y + m02, m10 * x + m11 * y + m12)
}

fn linear_gradient_points(paint: &Value) -> (f64, f64, f64, f64) {
    let Some(inverse) = inverse_matrix(matrix_from_paint(paint)) else {
        return (0.0, 0.5, 1.0, 0.5);
    };
    let start = transform_point(inverse, 0.0, 0.5);
    let end = transform_point(inverse, 1.0, 0.5);
    (start.0, start.1, end.0, end.1)
}

fn radial_gradient(paint: &Value) -> RadialGradient {
    let Some(inverse) = inverse_matrix(matrix_from_paint(paint)) else {
        return RadialGradient {
            cx: 0.5,
            cy: 0.5,
            radius: 0.5,
            transform: None,
        };
    };
    let center = transform_point(inverse, 0.5, 0.5);
    let radius_x = transform_point(inverse, 1.0, 0.5);
    let radius_y = transform_point(inverse, 0.5, 1.0);
    let rx = ((radius_x.0 - center.0).powi(2) + (radius_x.1 - center.1).powi(2))
        .sqrt()
        .max(0.0001);
    let ry = ((radius_y.0 - center.0).powi(2) + (radius_y.1 - center.1).powi(2))
        .sqrt()
        .max(0.0001);
    let angle = (radius_x.1 - center.1).atan2(radius_x.0 - center.0) * 180.0 / std::f64::consts::PI;
    let (radius, scale_x, scale_y) = if ry > rx {
        (ry, rx / ry, 1.0)
    } else {
        (rx, 1.0, ry / rx)
    };
    RadialGradient {
        cx: center.0,
        cy: center.1,
        radius,
        transform: Some(format!(
            "translate({} {}) rotate({}) scale({} {}) translate({} {})",
            format_number(center.0),
            format_number(center.1),
            format_number(angle),
            format_number(scale_x),
            format_number(scale_y),
            format_number(-center.0),
            format_number(-center.1),
        )),
    }
}

fn gradient_stops(paint: &Value) -> String {
    paint
        .get("stops")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|stop| {
            let offset = number(stop, "position").unwrap_or(0.0).clamp(0.0, 1.0) * 100.0;
            let color = parse_color(
                stop.get("color")
                    .and_then(Value::as_str)
                    .unwrap_or("rgba(0,0,0,1)"),
            );
            format!(
                "<stop offset=\"{}%\" stop-color=\"{}\" stop-opacity=\"{}\"/>",
                format_number(offset),
                escape_xml(&color.css),
                format_number(color.alpha),
            )
        })
        .collect()
}

fn parse_color(input: &str) -> CssColor {
    let text = input.trim();
    if let Some(inner) = text
        .strip_prefix("rgba(")
        .and_then(|value| value.strip_suffix(')'))
    {
        let parts: Vec<&str> = inner.split(',').map(str::trim).collect();
        if parts.len() == 4 {
            let r = parts[0]
                .parse::<f64>()
                .unwrap_or(0.0)
                .clamp(0.0, 255.0)
                .round();
            let g = parts[1]
                .parse::<f64>()
                .unwrap_or(0.0)
                .clamp(0.0, 255.0)
                .round();
            let b = parts[2]
                .parse::<f64>()
                .unwrap_or(0.0)
                .clamp(0.0, 255.0)
                .round();
            let alpha = parts[3].parse::<f64>().unwrap_or(1.0).clamp(0.0, 1.0);
            return CssColor {
                css: format!("rgb({r:.0},{g:.0},{b:.0})"),
                alpha,
            };
        }
    }
    if let Some(inner) = text
        .strip_prefix("rgb(")
        .and_then(|value| value.strip_suffix(')'))
    {
        return CssColor {
            css: format!("rgb({inner})"),
            alpha: 1.0,
        };
    }
    if text.eq_ignore_ascii_case("transparent") {
        return CssColor {
            css: "rgb(0,0,0)".to_owned(),
            alpha: 0.0,
        };
    }
    CssColor {
        css: if text.is_empty() {
            "rgb(0,0,0)".to_owned()
        } else {
            text.to_owned()
        },
        alpha: 1.0,
    }
}

fn line_height(node: &Value, font_size: f64) -> f64 {
    let value = number(node, "lineHeight").unwrap_or(font_size * 4.0 / 3.0);
    match node
        .get("lineHeightUnit")
        .and_then(Value::as_str)
        .unwrap_or("PIXELS")
    {
        "PERCENT" => (value / 100.0) * font_size,
        "RAW" if value <= 10.0 => value * font_size,
        "AUTO" => value.max(font_size * 4.0 / 3.0),
        _ if value <= 10.0 => value * font_size,
        _ => value,
    }
    .max(1.0)
}

fn letter_spacing(node: &Value, font_size: f64) -> f64 {
    let value = number(node, "letterSpacing").unwrap_or(0.0);
    if node.get("letterSpacingUnit").and_then(Value::as_str) == Some("PERCENT") {
        (value / 100.0) * font_size
    } else {
        value
    }
}

fn font_weight_from_style(style: &str) -> u16 {
    let normalized = style.to_ascii_lowercase().replace([' ', '-', '_'], "");
    if normalized.contains("black") || normalized.contains("heavy") {
        900
    } else if normalized.contains("extrabold") || normalized.contains("ultrabold") {
        800
    } else if normalized.contains("bold") {
        700
    } else if normalized.contains("semibold") || normalized.contains("demibold") {
        600
    } else if normalized.contains("medium") {
        500
    } else if normalized.contains("light") && !normalized.contains("extralight") {
        300
    } else if normalized.contains("extralight") || normalized.contains("ultralight") {
        200
    } else if normalized.contains("thin") || normalized.contains("hairline") {
        100
    } else {
        400
    }
}

fn apply_text_case(text: &str, text_case: Option<&str>) -> String {
    match text_case {
        Some("UPPER") | Some("UPPERCASE") => text.to_uppercase(),
        Some("LOWER") | Some("LOWERCASE") => text.to_lowercase(),
        Some("TITLE") | Some("TITLECASE") => text
            .split_whitespace()
            .map(|word| {
                let mut chars = word.chars();
                chars.next().map_or_else(String::new, |first| {
                    first.to_uppercase().collect::<String>() + chars.as_str()
                })
            })
            .collect::<Vec<_>>()
            .join(" "),
        _ => text.to_owned(),
    }
}

fn css_font_family_list(primary: &str, configured: Option<&Vec<String>>) -> String {
    let mut stack = configured.cloned().unwrap_or_default();
    if !stack.iter().any(|family| family == primary) {
        stack.insert(0, primary.to_owned());
    }
    if !stack.iter().any(|family| is_generic_font_family(family)) {
        stack.push("sans-serif".to_owned());
    }
    stack
        .into_iter()
        .map(|family| {
            if is_generic_font_family(&family) {
                family
            } else {
                format!("'{}'", family.replace('\\', "\\\\").replace('\'', "\\'"))
            }
        })
        .collect::<Vec<_>>()
        .join(", ")
}

fn is_generic_font_family(family: &str) -> bool {
    matches!(
        family.to_ascii_lowercase().as_str(),
        "serif"
            | "sans-serif"
            | "monospace"
            | "cursive"
            | "fantasy"
            | "system-ui"
            | "ui-serif"
            | "ui-sans-serif"
            | "ui-monospace"
            | "ui-rounded"
            | "emoji"
            | "math"
            | "fangsong"
    )
}

fn text_direction(text: &str) -> &'static str {
    if text.chars().any(|character| {
        matches!(
            character as u32,
            0x0590..=0x08ff | 0xfb1d..=0xfdff | 0xfe70..=0xfefc
        )
    }) {
        "rtl"
    } else {
        "ltr"
    }
}

fn css_blend_mode(mode: &str) -> Option<String> {
    let normalized = mode.trim().to_ascii_lowercase().replace('_', "-");
    (!matches!(
        normalized.as_str(),
        "" | "normal" | "pass-through" | "pass_through"
    ))
    .then_some(normalized)
}

fn clamp_unit(value: f64) -> f64 {
    value.clamp(0.0, 1.0)
}

fn sanitize_id(value: &str) -> String {
    value
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '-' | '_') {
                character
            } else {
                '_'
            }
        })
        .collect()
}

fn escape_xml(value: &str) -> String {
    let mut output = String::with_capacity(value.len());
    for character in value.chars() {
        match character {
            '&' => output.push_str("&amp;"),
            '<' => output.push_str("&lt;"),
            '>' => output.push_str("&gt;"),
            '"' => output.push_str("&quot;"),
            '\'' => output.push_str("&apos;"),
            _ => output.push(character),
        }
    }
    output
}

fn format_number(value: f64) -> String {
    if !value.is_finite() {
        return "0".to_owned();
    }
    let mut output = format!("{value:.6}");
    while output.contains('.') && output.ends_with('0') {
        output.pop();
    }
    if output.ends_with('.') {
        output.pop();
    }
    if output == "-0" {
        "0".to_owned()
    } else {
        output
    }
}

#[cfg(test)]
mod tests {
    use yrs::Doc;

    use super::*;
    use crate::scene::PageRenderOptions;

    #[test]
    fn renders_real_scene_geometry_and_revision_metadata() {
        let manifest = serde_json::json!({
            "schemaVersion": 1,
            "pages": [{"id":"p", "bounds":{"x":0,"y":0,"w":170,"h":56}, "topLevelIds":["button"]}],
            "nodes": [
                {
                    "id":"button", "pageId":"p", "type":"FRAME", "index":2,
                    "x":0,"y":0,"width":170,"height":56,"clipsContent":true,
                    "absoluteTransform":{"m00":1,"m01":0,"m02":0,"m10":0,"m11":1,"m12":0},
                    "fills":[{"type":"SOLID","color":"rgba(255,79,110,1)"}],
                    "vectorPaths":[{"svgPath":"M0 12C0 5.37 5.37 0 12 0H158C164.63 0 170 5.37 170 12V44C170 50.63 164.63 56 158 56H12C5.37 56 0 50.63 0 44Z"}]
                },
                {
                    "id":"label", "parentId":"button", "pageId":"p", "type":"TEXT", "index":1,
                    "x":16,"y":17,"width":40,"height":22,
                    "absoluteTransform":{"m00":1,"m01":0,"m02":16,"m10":0,"m11":1,"m12":17},
                    "text":"Add", "fontFamily":"Inter", "fontStyle":"Medium", "fontSize":16,"lineHeight":22,
                    "fills":[{"type":"SOLID","color":"rgba(255,255,255,1)"}]
                }
            ],
            "fontStacks": {"Inter":["Inter","Arial","sans-serif"]},
            "imageMap": {}
        });
        let document = CanonicalDocument::project(Some(manifest), &Doc::new(), 19).unwrap();
        let rendered = document
            .render_svg(&PageRenderOptions::new("p"), &RenderAssets::default())
            .unwrap();
        assert!(rendered.svg.contains("data-source-revision=\"19\""));
        assert!(rendered.svg.contains("data-node-id=\"button\""));
        assert!(rendered.svg.contains("rgb(255,79,110)"));
        assert!(rendered.svg.contains(">Add</text>"));
        assert!(rendered
            .svg
            .contains("font-family=\"&apos;Inter&apos;, &apos;Arial&apos;, sans-serif\""));
        assert!(!rendered.svg.contains("synthetic"));
    }

    #[test]
    fn gradient_transform_matches_viewer_projection_formula() {
        let paint = serde_json::json!({
            "transform": {"m00":0,"m01":1,"m02":0,"m10":-1,"m11":0,"m12":1}
        });
        let (x1, y1, x2, y2) = linear_gradient_points(&paint);
        assert!((x1 - 0.5).abs() < 0.001);
        assert!((y1 - 0.0).abs() < 0.001);
        assert!((x2 - 0.5).abs() < 0.001);
        assert!((y2 - 1.0).abs() < 0.001);
    }

    #[test]
    fn frame_background_visibility_excludes_only_the_frame_fill() {
        let manifest = serde_json::json!({
            "schemaVersion": 1,
            "pages": [{"id":"p", "bounds":{"x":0,"y":0,"w":100,"h":100}, "topLevelIds":["frame"]}],
            "nodes": [
                {
                    "id":"frame", "pageId":"p", "type":"FRAME", "index":1,
                    "x":0,"y":0,"width":100,"height":100,
                    "absoluteTransform":{"m00":1,"m01":0,"m02":0,"m10":0,"m11":1,"m12":0},
                    "backgroundVisible":false,
                    "fills":[{"type":"SOLID","color":"rgba(255,0,0,1)"}],
                    "vectorPaths":[{"svgPath":"M0 0H100V100H0Z"}]
                },
                {
                    "id":"child", "parentId":"frame", "pageId":"p", "type":"RECTANGLE", "index":1,
                    "x":20,"y":20,"width":60,"height":60,
                    "absoluteTransform":{"m00":1,"m01":0,"m02":20,"m10":0,"m11":1,"m12":20},
                    "fills":[{"type":"SOLID","color":"rgba(0,255,0,1)"}],
                    "vectorPaths":[{"svgPath":"M0 0H60V60H0Z"}]
                }
            ],
            "imageMap": {}
        });
        let document = CanonicalDocument::project(Some(manifest), &Doc::new(), 1).unwrap();
        let rendered = document
            .render_svg(&PageRenderOptions::new("p"), &RenderAssets::default())
            .unwrap();

        assert!(!rendered.svg.contains("rgb(255,0,0)"));
        assert!(rendered.svg.contains("rgb(0,255,0)"));
        assert!(rendered.svg.contains("data-node-id=\"frame\""));
        assert!(rendered.svg.contains("data-node-id=\"child\""));
    }
}
