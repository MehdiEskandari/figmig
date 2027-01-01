// FILE: Command.rs
pub const COMMAND_STRIDE: usize = 24;

pub const KIND_FILL_RECT: f32 = 1.0;
pub const KIND_STROKE_RECT: f32 = 2.0;
pub const KIND_LINE: f32 = 3.0;
pub const KIND_FILL_ROUND_RECT: f32 = 4.0;
pub const KIND_STROKE_ROUND_RECT: f32 = 5.0;
pub const KIND_IMAGE_RECT: f32 = 6.0;
pub const KIND_LINEAR_GRADIENT_RECT: f32 = 7.0;
pub const KIND_TEXT_GLYPH: f32 = 8.0;
pub const KIND_DROP_SHADOW_RECT: f32 = 9.0;
pub const KIND_BACKGROUND_BLUR_RECT: f32 = 10.0;
pub const KIND_INNER_SHADOW_RECT: f32 = 11.0;
pub const KIND_FILL_TRIANGLE: f32 = 12.0;
pub const KIND_COMMAND_METADATA: f32 = 13.0;
pub const SHAPE_KIND_ELLIPSE: f32 = 1.0;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct GpuCommand {
    pub kind: f32,
    pub x0: f32,
    pub y0: f32,
    pub x1: f32,
    pub y1: f32,
    pub r: f32,
    pub g: f32,
    pub b: f32,
    pub a: f32,
    pub line_width: f32,
    pub reserved0: f32,
    pub reserved1: f32,
    pub reserved2: f32,
    pub reserved3: f32,
    pub reserved4: f32,
    pub reserved5: f32,
    pub reserved6: f32,
    pub reserved7: f32,
    pub reserved8: f32,
    pub reserved9: f32,
    pub reserved10: f32,
    pub reserved11: f32,
    pub reserved12: f32,
    pub reserved13: f32,
}

impl GpuCommand {
    fn with_shape_kind(mut self, shape_kind: f32) -> Self {
        self.reserved5 = shape_kind;
        self
    }

    pub fn metadata(blend_mode: f32, clip_rect: Option<[f32; 4]>) -> Self {
        let clip = clip_rect.unwrap_or([0.0, 0.0, 0.0, 0.0]);
        Self {
            kind: KIND_COMMAND_METADATA,
            x0: clip[0],
            y0: clip[1],
            x1: clip[2],
            y1: clip[3],
            r: blend_mode,
            g: if clip_rect.is_some() { 1.0 } else { 0.0 },
            b: 0.0,
            a: 0.0,
            line_width: 0.0,
            reserved0: 0.0,
            reserved1: 0.0,
            reserved2: 0.0,
            reserved3: 0.0,
            reserved4: 0.0,
            reserved5: 0.0,
            reserved6: 0.0,
            reserved7: 0.0,
            reserved8: 0.0,
            reserved9: 0.0,
            reserved10: 0.0,
            reserved11: 0.0,
            reserved12: 0.0,
            reserved13: 0.0,
        }
    }

    pub fn fill_rect(x: f32, y: f32, w: f32, h: f32, color: [f32; 4]) -> Self {
        Self {
            kind: KIND_FILL_RECT,
            x0: x,
            y0: y,
            x1: w,
            y1: h,
            r: color[0],
            g: color[1],
            b: color[2],
            a: color[3],
            line_width: 0.0,
            reserved0: 0.0,
            reserved1: 0.0,
            reserved2: 0.0,
            reserved3: 0.0,
            reserved4: 0.0,
            reserved5: 0.0,
            reserved6: 0.0,
            reserved7: 0.0,
            reserved8: 0.0,
            reserved9: 0.0,
            reserved10: 0.0,
            reserved11: 0.0,
            reserved12: 0.0,
            reserved13: 0.0,
        }
    }

    pub fn crisp_fill_rect(x: f32, y: f32, w: f32, h: f32, color: [f32; 4]) -> Self {
        let mut command = Self::fill_rect(x, y, w, h, color);
        command.reserved1 = 1.0;
        command
    }

    pub fn stroke_rect(x: f32, y: f32, w: f32, h: f32, color: [f32; 4], line_width: f32) -> Self {
        Self {
            kind: KIND_STROKE_RECT,
            x0: x,
            y0: y,
            x1: w,
            y1: h,
            r: color[0],
            g: color[1],
            b: color[2],
            a: color[3],
            line_width,
            reserved0: 0.0,
            reserved1: 0.0,
            reserved2: 0.0,
            reserved3: 0.0,
            reserved4: 0.0,
            reserved5: 0.0,
            reserved6: 0.0,
            reserved7: 0.0,
            reserved8: 0.0,
            reserved9: 0.0,
            reserved10: 0.0,
            reserved11: 0.0,
            reserved12: 0.0,
            reserved13: 0.0,
        }
    }

    pub fn line(x1: f32, y1: f32, x2: f32, y2: f32, color: [f32; 4], line_width: f32) -> Self {
        Self {
            kind: KIND_LINE,
            x0: x1,
            y0: y1,
            x1: x2,
            y1: y2,
            r: color[0],
            g: color[1],
            b: color[2],
            a: color[3],
            line_width,
            reserved0: 0.0,
            reserved1: 0.0,
            reserved2: 0.0,
            reserved3: 0.0,
            reserved4: 0.0,
            reserved5: 0.0,
            reserved6: 0.0,
            reserved7: 0.0,
            reserved8: 0.0,
            reserved9: 0.0,
            reserved10: 0.0,
            reserved11: 0.0,
            reserved12: 0.0,
            reserved13: 0.0,
        }
    }

    pub fn fill_triangle(
        x0: f32,
        y0: f32,
        x1: f32,
        y1: f32,
        x2: f32,
        y2: f32,
        color: [f32; 4],
    ) -> Self {
        Self::fill_triangle_vertex_colors(x0, y0, x1, y1, x2, y2, color, color, color)
    }

    pub fn fill_triangle_vertex_colors(
        x0: f32,
        y0: f32,
        x1: f32,
        y1: f32,
        x2: f32,
        y2: f32,
        color0: [f32; 4],
        color1: [f32; 4],
        color2: [f32; 4],
    ) -> Self {
        Self {
            kind: KIND_FILL_TRIANGLE,
            x0,
            y0,
            x1,
            y1,
            r: color0[0],
            g: color0[1],
            b: color0[2],
            a: color0[3],
            line_width: x2,
            reserved0: y2,
            reserved1: color1[0],
            reserved2: color1[1],
            reserved3: color1[2],
            reserved4: color1[3],
            reserved5: color2[0],
            reserved6: color2[1],
            reserved7: color2[2],
            reserved8: color2[3],
            reserved9: 0.0,
            reserved10: 0.0,
            reserved11: 0.0,
            reserved12: 0.0,
            reserved13: 0.0,
        }
    }

    pub fn fill_round_rect(
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        color: [f32; 4],
        corner_radius: f32,
    ) -> Self {
        Self {
            kind: KIND_FILL_ROUND_RECT,
            x0: x,
            y0: y,
            x1: w,
            y1: h,
            r: color[0],
            g: color[1],
            b: color[2],
            a: color[3],
            line_width: 0.0,
            reserved0: corner_radius,
            reserved1: 0.0,
            reserved2: 0.0,
            reserved3: 0.0,
            reserved4: 0.0,
            reserved5: 0.0,
            reserved6: 0.0,
            reserved7: 0.0,
            reserved8: 0.0,
            reserved9: 0.0,
            reserved10: 0.0,
            reserved11: 0.0,
            reserved12: 0.0,
            reserved13: 0.0,
        }
    }

    pub fn stroke_round_rect(
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        color: [f32; 4],
        line_width: f32,
        corner_radius: f32,
    ) -> Self {
        Self {
            kind: KIND_STROKE_ROUND_RECT,
            x0: x,
            y0: y,
            x1: w,
            y1: h,
            r: color[0],
            g: color[1],
            b: color[2],
            a: color[3],
            line_width,
            reserved0: corner_radius,
            reserved1: 0.0,
            reserved2: 0.0,
            reserved3: 0.0,
            reserved4: 0.0,
            reserved5: 0.0,
            reserved6: 0.0,
            reserved7: 0.0,
            reserved8: 0.0,
            reserved9: 0.0,
            reserved10: 0.0,
            reserved11: 0.0,
            reserved12: 0.0,
            reserved13: 0.0,
        }
    }

    pub fn image_rect(
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        image_id: u32,
        opacity: f32,
        corner_radius: f32,
        uv_min: [f32; 2],
        uv_max: [f32; 2],
        rotation: f32,
    ) -> Self {
        let mut command = Self {
            kind: KIND_IMAGE_RECT,
            x0: x,
            y0: y,
            x1: w,
            y1: h,
            r: image_id as f32,
            g: opacity,
            b: 0.0,
            a: 0.0,
            line_width: corner_radius,
            reserved0: 0.0,
            reserved1: 0.0,
            reserved2: 0.0,
            reserved3: 0.0,
            reserved4: rotation,
            reserved5: 0.0,
            reserved6: 0.0,
            reserved7: 0.0,
            reserved8: 0.0,
            reserved9: 0.0,
            reserved10: 0.0,
            reserved11: 0.0,
            reserved12: 0.0,
            reserved13: 0.0,
        };
        command.set_uv(uv_min, uv_max);
        command
    }

    pub fn linear_gradient_rect(
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        gradient_id: u32,
        corner_radius: f32,
    ) -> Self {
        Self {
            kind: KIND_LINEAR_GRADIENT_RECT,
            x0: x,
            y0: y,
            x1: w,
            y1: h,
            r: gradient_id as f32,
            g: 0.0,
            b: 0.0,
            a: 0.0,
            line_width: corner_radius,
            reserved0: 0.0,
            reserved1: 0.0,
            reserved2: 0.0,
            reserved3: 0.0,
            reserved4: 0.0,
            reserved5: 0.0,
            reserved6: 0.0,
            reserved7: 0.0,
            reserved8: 0.0,
            reserved9: 0.0,
            reserved10: 0.0,
            reserved11: 0.0,
            reserved12: 0.0,
            reserved13: 0.0,
        }
    }

    pub fn background_blur_rect(x: f32, y: f32, w: f32, h: f32, radius: f32, corner: f32) -> Self {
        Self {
            kind: KIND_BACKGROUND_BLUR_RECT,
            x0: x,
            y0: y,
            x1: w,
            y1: h,
            r: 0.0,
            g: 0.0,
            b: 0.0,
            a: 1.0,
            line_width: radius,
            reserved0: corner,
            reserved1: 0.0,
            reserved2: 0.0,
            reserved3: 0.0,
            reserved4: 0.0,
            reserved5: 0.0,
            reserved6: 0.0,
            reserved7: 0.0,
            reserved8: 0.0,
            reserved9: 0.0,
            reserved10: 0.0,
            reserved11: 0.0,
            reserved12: 0.0,
            reserved13: 0.0,
        }
    }

    pub fn inner_shadow_rect(
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        color: [f32; 4],
        sigma: f32,
        corner: f32,
        offset: [f32; 2],
    ) -> Self {
        Self {
            kind: KIND_INNER_SHADOW_RECT,
            x0: x,
            y0: y,
            x1: w,
            y1: h,
            r: color[0],
            g: color[1],
            b: color[2],
            a: color[3],
            line_width: sigma,
            reserved0: corner,
            reserved1: offset[0],
            reserved2: offset[1],
            reserved3: 0.0,
            reserved4: 0.0,
            reserved5: 0.0,
            reserved6: 0.0,
            reserved7: 0.0,
            reserved8: 0.0,
            reserved9: 0.0,
            reserved10: 0.0,
            reserved11: 0.0,
            reserved12: 0.0,
            reserved13: 0.0,
        }
    }

    pub fn drop_shadow_rect(
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        color: [f32; 4],
        sigma: f32,
        corner: f32,
        inner: [f32; 4],
    ) -> Self {
        Self {
            kind: KIND_DROP_SHADOW_RECT,
            x0: x,
            y0: y,
            x1: w,
            y1: h,
            r: color[0],
            g: color[1],
            b: color[2],
            a: color[3],
            line_width: sigma,
            reserved0: corner,
            reserved1: inner[0],
            reserved2: inner[1],
            reserved3: inner[2],
            reserved4: inner[3],
            reserved5: 0.0,
            reserved6: 0.0,
            reserved7: 0.0,
            reserved8: 0.0,
            reserved9: 0.0,
            reserved10: 0.0,
            reserved11: 0.0,
            reserved12: 0.0,
            reserved13: 0.0,
        }
    }

    pub fn text_glyph(
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        texture_id: u32,
        color: [f32; 4],
        uv_min: [f32; 2],
        uv_max: [f32; 2],
        sdf_range: f32,
    ) -> Self {
        let mut command = Self {
            kind: KIND_TEXT_GLYPH,
            x0: x,
            y0: y,
            x1: w,
            y1: h,
            r: color[0],
            g: color[1],
            b: color[2],
            a: color[3],
            line_width: texture_id as f32,
            reserved0: 0.0,
            reserved1: 0.0,
            reserved2: 0.0,
            reserved3: 0.0,
            reserved4: sdf_range,
            reserved5: 0.0,
            reserved6: 0.0,
            reserved7: 0.0,
            reserved8: 0.0,
            reserved9: 0.0,
            reserved10: 0.0,
            reserved11: 0.0,
            reserved12: 0.0,
            reserved13: 0.0,
        };
        command.set_uv(uv_min, uv_max);
        command
    }

    pub fn fill_ellipse(x: f32, y: f32, w: f32, h: f32, color: [f32; 4]) -> Self {
        Self::fill_round_rect(x, y, w, h, color, 0.0).with_shape_kind(SHAPE_KIND_ELLIPSE)
    }

    pub fn stroke_ellipse(
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        color: [f32; 4],
        line_width: f32,
    ) -> Self {
        Self::stroke_round_rect(x, y, w, h, color, line_width, 0.0)
            .with_shape_kind(SHAPE_KIND_ELLIPSE)
    }

    pub fn image_ellipse(
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        image_id: u32,
        opacity: f32,
        uv_min: [f32; 2],
        uv_max: [f32; 2],
    ) -> Self {
        Self::image_rect(x, y, w, h, image_id, opacity, 0.0, uv_min, uv_max, 0.0)
            .with_shape_kind(SHAPE_KIND_ELLIPSE)
    }

    pub fn linear_gradient_ellipse(x: f32, y: f32, w: f32, h: f32, gradient_id: u32) -> Self {
        Self::linear_gradient_rect(x, y, w, h, gradient_id, 0.0).with_shape_kind(SHAPE_KIND_ELLIPSE)
    }

    pub fn set_uv(&mut self, min: [f32; 2], max: [f32; 2]) {
        self.reserved0 = min[0];
        self.reserved1 = min[1];
        self.reserved2 = max[0];
        self.reserved3 = max[1];
    }
}

pub fn encode_commands(commands: &[GpuCommand], target: &mut Vec<f32>) {
    let needed = commands.len() * COMMAND_STRIDE;
    target.clear();
    if target.capacity() < needed {
        target.reserve(needed - target.capacity());
    }
    for c in commands {
        let data = [
            c.kind,
            c.x0,
            c.y0,
            c.x1,
            c.y1,
            c.r,
            c.g,
            c.b,
            c.a,
            c.line_width,
            c.reserved0,
            c.reserved1,
            c.reserved2,
            c.reserved3,
            c.reserved4,
            c.reserved5,
            c.reserved6,
            c.reserved7,
            c.reserved8,
            c.reserved9,
            c.reserved10,
            c.reserved11,
            c.reserved12,
            c.reserved13,
        ];
        target.extend_from_slice(&data);
    }
}
