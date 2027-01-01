use std::borrow::Cow;
use std::env;
use std::fs;
use std::process::ExitCode;
use std::time::Instant;

use lyon_path::builder::SvgPathBuilder;
use lyon_path::geom::{point, vector, Angle};
use lyon_path::{ArcFlags, Path};
use lyon_tessellation::geometry_builder::{BuffersBuilder, FillVertexConstructor, VertexBuffers};
use lyon_tessellation::{FillOptions, FillRule, FillTessellator, FillVertex};
use serde::{Deserialize, Serialize};
use svgtypes::{PathParser, PathSegment};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest<'a> {
    #[serde(default, borrow)]
    pages: Vec<Page<'a>>,
    #[serde(default, borrow)]
    nodes: Vec<Node<'a>>,
}

#[derive(Deserialize)]
struct Page<'a> {
    #[serde(default, borrow)]
    id: Option<Cow<'a, str>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Node<'a> {
    #[serde(default, borrow)]
    page_id: Option<Cow<'a, str>>,
    #[serde(default = "default_true")]
    visible: bool,
    #[serde(default, borrow)]
    vector_paths: Vec<VectorPath<'a>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VectorPath<'a> {
    #[serde(default, borrow)]
    svg_path: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    winding_rule: Option<Cow<'a, str>>,
    #[serde(default)]
    segment_count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TessellationResult {
    tolerance: f32,
    milliseconds: f64,
    vertices: usize,
    triangles: usize,
    failed_paths: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Report<'a> {
    manifest_bytes: usize,
    page_index: usize,
    page_id: &'a str,
    path_limit: Option<usize>,
    path_count: usize,
    declared_segment_count: usize,
    json_parse_milliseconds: f64,
    svg_parse_milliseconds: f64,
    svg_parse_failures: usize,
    tessellation: Vec<TessellationResult>,
}

struct Position;

impl FillVertexConstructor<[f32; 2]> for Position {
    fn new_vertex(&mut self, vertex: FillVertex<'_>) -> [f32; 2] {
        vertex.position().to_array()
    }
}

fn main() -> ExitCode {
    let Some(path) = env::args().nth(1) else {
        eprintln!("usage: vector_tessellation <manifest.json> [page-index]");
        return ExitCode::from(2);
    };
    let page_index = env::args()
        .nth(2)
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(0);
    let path_limit = env::args()
        .nth(3)
        .and_then(|value| value.parse::<usize>().ok());
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) => {
            eprintln!("failed to read {path}: {error}");
            return ExitCode::FAILURE;
        }
    };
    let json_started = Instant::now();
    let manifest: Manifest<'_> = match serde_json::from_slice(&bytes) {
        Ok(manifest) => manifest,
        Err(error) => {
            eprintln!("failed to parse {path}: {error}");
            return ExitCode::FAILURE;
        }
    };
    let json_elapsed = json_started.elapsed();
    let Some(page_id) = manifest
        .pages
        .get(page_index)
        .and_then(|page| page.id.as_deref())
    else {
        eprintln!("page index {page_index} is unavailable");
        return ExitCode::from(2);
    };
    let mut source_paths = manifest
        .nodes
        .iter()
        .filter(|node| node.visible && node.page_id.as_deref() == Some(page_id))
        .flat_map(|node| node.vector_paths.iter())
        .filter_map(|path| path.svg_path.as_deref().map(|svg| (path, svg)))
        .collect::<Vec<_>>();
    if let Some(path_limit) = path_limit {
        source_paths.truncate(path_limit);
    }
    let declared_segment_count = source_paths
        .iter()
        .map(|(path, _)| path.segment_count)
        .sum();

    let svg_started = Instant::now();
    let mut parsed_paths = Vec::with_capacity(source_paths.len());
    let mut svg_parse_failures = 0;
    for (source, svg) in &source_paths {
        match parse_svg_path(svg) {
            Ok(path) => parsed_paths.push((
                path,
                if source.winding_rule.as_deref() == Some("NONZERO") {
                    FillRule::NonZero
                } else {
                    FillRule::EvenOdd
                },
            )),
            Err(_) => svg_parse_failures += 1,
        }
    }
    let svg_elapsed = svg_started.elapsed();

    let mut results = Vec::new();
    for tolerance in [0.25_f32, 0.1, 0.05] {
        results.push(benchmark_tessellation(&parsed_paths, tolerance));
    }
    let report = Report {
        manifest_bytes: bytes.len(),
        page_index,
        page_id,
        path_limit,
        path_count: source_paths.len(),
        declared_segment_count,
        json_parse_milliseconds: json_elapsed.as_secs_f64() * 1_000.0,
        svg_parse_milliseconds: svg_elapsed.as_secs_f64() * 1_000.0,
        svg_parse_failures,
        tessellation: results,
    };
    println!("{}", serde_json::to_string(&report).unwrap());
    ExitCode::SUCCESS
}

fn default_true() -> bool {
    true
}

fn benchmark_tessellation(paths: &[(Path, FillRule)], tolerance: f32) -> TessellationResult {
    let started = Instant::now();
    let mut tessellator = FillTessellator::new();
    let mut buffers = VertexBuffers::<[f32; 2], u32>::new();
    let mut vertices = 0;
    let mut indices = 0;
    let mut failed_paths = 0;
    for (path, fill_rule) in paths {
        buffers.vertices.clear();
        buffers.indices.clear();
        let options = FillOptions::tolerance(tolerance).with_fill_rule(*fill_rule);
        let result = tessellator.tessellate_path(
            path,
            &options,
            &mut BuffersBuilder::new(&mut buffers, Position),
        );
        if result.is_err() {
            failed_paths += 1;
            continue;
        }
        vertices += buffers.vertices.len();
        indices += buffers.indices.len();
    }
    TessellationResult {
        tolerance,
        milliseconds: started.elapsed().as_secs_f64() * 1_000.0,
        vertices,
        triangles: indices / 3,
        failed_paths,
    }
}

fn parse_svg_path(source: &str) -> Result<Path, String> {
    let mut builder = Path::builder().with_svg();
    for segment in PathParser::from(source) {
        let segment = segment.map_err(|error| error.to_string())?;
        match segment {
            PathSegment::MoveTo { abs, x, y } => {
                if abs {
                    builder.move_to(point(x as f32, y as f32));
                } else {
                    builder.relative_move_to(vector(x as f32, y as f32));
                }
            }
            PathSegment::LineTo { abs, x, y } => {
                if abs {
                    builder.line_to(point(x as f32, y as f32));
                } else {
                    builder.relative_line_to(vector(x as f32, y as f32));
                }
            }
            PathSegment::HorizontalLineTo { abs, x } => {
                if abs {
                    builder.horizontal_line_to(x as f32);
                } else {
                    builder.relative_horizontal_line_to(x as f32);
                }
            }
            PathSegment::VerticalLineTo { abs, y } => {
                if abs {
                    builder.vertical_line_to(y as f32);
                } else {
                    builder.relative_vertical_line_to(y as f32);
                }
            }
            PathSegment::CurveTo {
                abs,
                x1,
                y1,
                x2,
                y2,
                x,
                y,
            } => {
                if abs {
                    builder.cubic_bezier_to(
                        point(x1 as f32, y1 as f32),
                        point(x2 as f32, y2 as f32),
                        point(x as f32, y as f32),
                    );
                } else {
                    builder.relative_cubic_bezier_to(
                        vector(x1 as f32, y1 as f32),
                        vector(x2 as f32, y2 as f32),
                        vector(x as f32, y as f32),
                    );
                }
            }
            PathSegment::SmoothCurveTo { abs, x2, y2, x, y } => {
                if abs {
                    builder.smooth_cubic_bezier_to(
                        point(x2 as f32, y2 as f32),
                        point(x as f32, y as f32),
                    );
                } else {
                    builder.smooth_relative_cubic_bezier_to(
                        vector(x2 as f32, y2 as f32),
                        vector(x as f32, y as f32),
                    );
                }
            }
            PathSegment::Quadratic { abs, x1, y1, x, y } => {
                if abs {
                    builder.quadratic_bezier_to(
                        point(x1 as f32, y1 as f32),
                        point(x as f32, y as f32),
                    );
                } else {
                    builder.relative_quadratic_bezier_to(
                        vector(x1 as f32, y1 as f32),
                        vector(x as f32, y as f32),
                    );
                }
            }
            PathSegment::SmoothQuadratic { abs, x, y } => {
                if abs {
                    builder.smooth_quadratic_bezier_to(point(x as f32, y as f32));
                } else {
                    builder.smooth_relative_quadratic_bezier_to(vector(x as f32, y as f32));
                }
            }
            PathSegment::EllipticalArc {
                abs,
                rx,
                ry,
                x_axis_rotation,
                large_arc,
                sweep,
                x,
                y,
            } => {
                let radii = vector(rx.abs() as f32, ry.abs() as f32);
                let rotation = Angle::degrees(x_axis_rotation as f32);
                let flags = ArcFlags { large_arc, sweep };
                if abs {
                    builder.arc_to(radii, rotation, flags, point(x as f32, y as f32));
                } else {
                    builder.relative_arc_to(radii, rotation, flags, vector(x as f32, y as f32));
                }
            }
            PathSegment::ClosePath { .. } => builder.close(),
        }
    }
    Ok(builder.build())
}
