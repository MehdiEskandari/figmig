use std::ptr;

use lyon_path::builder::SvgPathBuilder;
use lyon_path::geom::{point, vector, Angle};
use lyon_path::{ArcFlags, Path};
use lyon_tessellation::geometry_builder::{BuffersBuilder, FillVertexConstructor, VertexBuffers};
use lyon_tessellation::{FillOptions, FillRule, FillTessellator, FillVertex};
use svgtypes::{PathParser, PathSegment};

use crate::{FigmigAffineTransform, FigmigPrimitiveRange};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum NativeVectorFillRule {
    EvenOdd,
    NonZero,
}

impl NativeVectorFillRule {
    fn lyon(self) -> FillRule {
        match self {
            Self::EvenOdd => FillRule::EvenOdd,
            Self::NonZero => FillRule::NonZero,
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct NativeVectorPathSource {
    pub resource_index: u32,
    pub transform: FigmigAffineTransform,
    pub rgba8: u32,
    pub fill_rule: NativeVectorFillRule,
    pub svg_path: String,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct FigmigVectorVertex {
    pub x: f32,
    pub y: f32,
    pub rgba8: u32,
    pub reserved: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct FigmigVectorMeshBatch {
    pub vertices: *const FigmigVectorVertex,
    pub ranges: *const FigmigPrimitiveRange,
    pub vertex_count: usize,
    pub range_count: usize,
    pub source_path_count: usize,
    pub failed_path_count: usize,
    pub tolerance: f32,
    pub _padding: u32,
    pub revision: u64,
    pub topology_revision: u64,
}

impl Default for FigmigVectorMeshBatch {
    fn default() -> Self {
        Self {
            vertices: ptr::null(),
            ranges: ptr::null(),
            vertex_count: 0,
            range_count: 0,
            source_path_count: 0,
            failed_path_count: 0,
            tolerance: 0.0,
            _padding: 0,
            revision: 0,
            topology_revision: 0,
        }
    }
}

pub struct FigmigVectorJob {
    sources: Vec<NativeVectorPathSource>,
    vertices: Vec<FigmigVectorVertex>,
    ranges: Vec<FigmigPrimitiveRange>,
    failed_path_count: usize,
    tolerance: f32,
    revision: u64,
    topology_revision: u64,
}

impl FigmigVectorJob {
    pub(crate) fn new(
        sources: Vec<NativeVectorPathSource>,
        tolerance: f32,
        revision: u64,
        topology_revision: u64,
    ) -> Option<Self> {
        if !tolerance.is_finite() || tolerance <= 0.0 {
            return None;
        }
        Some(Self {
            sources,
            vertices: Vec::new(),
            ranges: Vec::new(),
            failed_path_count: 0,
            tolerance,
            revision,
            topology_revision,
        })
    }

    pub fn tessellate(&mut self) {
        self.vertices.clear();
        self.ranges.clear();
        self.failed_path_count = 0;
        let mut tessellator = FillTessellator::new();
        let mut buffers = VertexBuffers::<[f32; 2], u32>::new();
        for source in &self.sources {
            while self.ranges.len() <= source.resource_index as usize {
                self.ranges.push(FigmigPrimitiveRange {
                    first: self.vertices.len() as u32,
                    count: 0,
                });
            }
            let first_vertex = self.vertices.len();
            let Ok(path) = parse_svg_path(&source.svg_path) else {
                self.failed_path_count += 1;
                continue;
            };
            buffers.vertices.clear();
            buffers.indices.clear();
            let options =
                FillOptions::tolerance(self.tolerance).with_fill_rule(source.fill_rule.lyon());
            if tessellator
                .tessellate_path(
                    &path,
                    &options,
                    &mut BuffersBuilder::new(&mut buffers, Position),
                )
                .is_err()
            {
                self.failed_path_count += 1;
                continue;
            }
            self.vertices.reserve(buffers.indices.len());
            for index in &buffers.indices {
                let local = buffers.vertices[*index as usize];
                self.vertices.push(FigmigVectorVertex {
                    x: source.transform.m00 * local[0]
                        + source.transform.m01 * local[1]
                        + source.transform.m02,
                    y: source.transform.m10 * local[0]
                        + source.transform.m11 * local[1]
                        + source.transform.m12,
                    rgba8: source.rgba8,
                    reserved: 0,
                });
            }
            let appended = self.vertices.len() - first_vertex;
            self.ranges[source.resource_index as usize].count = self.ranges
                [source.resource_index as usize]
                .count
                .saturating_add(appended as u32);
        }
        self.vertices.shrink_to_fit();
        self.ranges.shrink_to_fit();
    }

    pub fn batch(&self) -> FigmigVectorMeshBatch {
        FigmigVectorMeshBatch {
            vertices: self.vertices.as_ptr(),
            ranges: self.ranges.as_ptr(),
            vertex_count: self.vertices.len(),
            range_count: self.ranges.len(),
            source_path_count: self.sources.len(),
            failed_path_count: self.failed_path_count,
            tolerance: self.tolerance,
            _padding: 0,
            revision: self.revision,
            topology_revision: self.topology_revision,
        }
    }
}

struct Position;

impl FillVertexConstructor<[f32; 2]> for Position {
    fn new_vertex(&mut self, vertex: FillVertex<'_>) -> [f32; 2] {
        vertex.position().to_array()
    }
}

pub fn parse_svg_path(source: &str) -> Result<Path, String> {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn worker_tessellates_affine_world_triangles() {
        let source = NativeVectorPathSource {
            resource_index: 0,
            transform: FigmigAffineTransform {
                m02: 10.0,
                m12: 20.0,
                ..FigmigAffineTransform::default()
            },
            rgba8: 0xff00_ff00,
            fill_rule: NativeVectorFillRule::NonZero,
            svg_path: "M 0 0 L 4 0 L 4 3 Z".to_owned(),
        };
        let mut job = FigmigVectorJob::new(vec![source], 0.1, 4, 2).unwrap();
        job.tessellate();
        let batch = job.batch();
        assert_eq!(batch.source_path_count, 1);
        assert_eq!(batch.failed_path_count, 0);
        assert_eq!(batch.vertex_count, 3);
        assert_eq!(batch.revision, 4);
        assert!(job.vertices.iter().all(|vertex| {
            vertex.x >= 10.0 && vertex.x <= 14.0 && vertex.y >= 20.0 && vertex.y <= 23.0
        }));
    }
}
