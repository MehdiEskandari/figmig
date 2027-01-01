// FILE: Camera.rs
const CANVAS_ZOOM_MIN_SCALE: f32 = 0.02;
const CANVAS_ZOOM_MAX_SCALE: f32 = 256.0;

#[derive(Clone, Copy, Debug)]
pub struct Camera {
    pub pan_x: f32,
    pub pan_y: f32,
    pub zoom: f32,
    pub viewport_w: f32,
    pub viewport_h: f32,
    pub dpr: f32,
}

impl Default for Camera {
    fn default() -> Self {
        Self {
            pan_x: 0.0,
            pan_y: 0.0,
            zoom: 1.0,
            viewport_w: 0.0,
            viewport_h: 0.0,
            dpr: 1.0,
        }
    }
}

impl Camera {
    pub fn set(
        &mut self,
        pan_x: f32,
        pan_y: f32,
        zoom: f32,
        viewport_w: f32,
        viewport_h: f32,
        dpr: f32,
    ) {
        self.pan_x = pan_x;
        self.pan_y = pan_y;
        self.zoom = zoom.clamp(CANVAS_ZOOM_MIN_SCALE, CANVAS_ZOOM_MAX_SCALE);
        self.viewport_w = viewport_w.max(0.0);
        self.viewport_h = viewport_h.max(0.0);
        self.dpr = dpr.max(1.0);
    }

    pub fn grid_step_world(&self) -> f32 {
        let mut world_step = 8.0;
        while world_step * self.zoom < 24.0 {
            world_step *= 2.0;
        }
        while world_step * self.zoom > 112.0 && world_step > 1.0 {
            world_step *= 0.5;
        }
        world_step
    }

    #[allow(dead_code)]
    pub fn device_zoom(&self) -> f32 {
        self.zoom * self.dpr
    }

    pub fn screen_to_scene_x(&self, screen_x: f32) -> f32 {
        (screen_x - self.pan_x) / self.zoom
    }

    pub fn screen_to_scene_y(&self, screen_y: f32) -> f32 {
        (screen_y - self.pan_y) / self.zoom
    }

    pub fn screen_to_scene_length(&self, screen_value: f32) -> f32 {
        screen_value / self.zoom
    }

    pub fn scene_to_screen_x(&self, scene_x: f32) -> f32 {
        scene_x * self.zoom + self.pan_x
    }

    pub fn scene_to_screen_y(&self, scene_y: f32) -> f32 {
        scene_y * self.zoom + self.pan_y
    }

    pub fn scene_to_screen_length(&self, scene_value: f32) -> f32 {
        scene_value * self.zoom
    }

    pub fn viewport_scene_rect(
        &self,
        inset_left: f32,
        inset_top: f32,
        inset_right: f32,
        inset_bottom: f32,
        padding_px: f32,
    ) -> (f32, f32, f32, f32) {
        let usable_width = (self.viewport_w - inset_left - inset_right).max(1.0);
        let usable_height = (self.viewport_h - inset_top - inset_bottom).max(1.0);
        let padding_scene = padding_px.max(0.0) / self.zoom;
        (
            self.screen_to_scene_x(inset_left) - padding_scene,
            self.screen_to_scene_y(inset_top) - padding_scene,
            (usable_width / self.zoom + padding_scene * 2.0).max(1.0),
            (usable_height / self.zoom + padding_scene * 2.0).max(1.0),
        )
    }

    pub fn fit_to_scene_bounds(
        &self,
        bounds_x: f32,
        bounds_y: f32,
        bounds_w: f32,
        bounds_h: f32,
        inset_left: f32,
        inset_top: f32,
        inset_right: f32,
        inset_bottom: f32,
        padding_x: f32,
        padding_top: f32,
        padding_bottom: f32,
    ) -> (f32, f32, f32) {
        let safe_bounds_w = bounds_w.max(1.0);
        let safe_bounds_h = bounds_h.max(1.0);
        let usable_width = (self.viewport_w - inset_left - inset_right).max(1.0);
        let usable_height = (self.viewport_h - inset_top - inset_bottom).max(1.0);
        let fit_scale = ((usable_width - padding_x.max(0.0) * 2.0) / safe_bounds_w)
            .min((usable_height - padding_top.max(0.0) - padding_bottom.max(0.0)) / safe_bounds_h)
            .clamp(CANVAS_ZOOM_MIN_SCALE, CANVAS_ZOOM_MAX_SCALE);
        (
            fit_scale,
            (usable_width - safe_bounds_w * fit_scale) * 0.5 - bounds_x * fit_scale,
            padding_top.max(0.0)
                + (usable_height
                    - padding_top.max(0.0)
                    - padding_bottom.max(0.0)
                    - safe_bounds_h * fit_scale)
                    * 0.5
                - bounds_y * fit_scale,
        )
    }

    pub fn zoom_about_viewport_point(
        &self,
        next_scale: f32,
        viewport_x: f32,
        viewport_y: f32,
        _fit_scale: f32,
        inset_left: f32,
        inset_top: f32,
    ) -> (f32, f32, f32) {
        // Figma-parity infinite canvas: an absolute 2% zoom-out floor, not
        // a fit-relative one. The old fit_scale*0.4 floor stopped zoom-out
        // at ~14% on large docs, so you couldn't pull back to see the whole
        // canvas the way Figma allows. _fit_scale is kept to preserve the
        // wasm-bindgen export signature.
        let min_scale = CANVAS_ZOOM_MIN_SCALE;
        let max_scale = CANVAS_ZOOM_MAX_SCALE;
        let clamped_scale = next_scale.clamp(min_scale, max_scale);
        let stage_x = viewport_x - inset_left;
        let stage_y = viewport_y - inset_top;
        let state_pan_x = self.pan_x - inset_left;
        let state_pan_y = self.pan_y - inset_top;
        let scene_x = (stage_x - state_pan_x) / self.zoom;
        let scene_y = (stage_y - state_pan_y) / self.zoom;
        (
            clamped_scale,
            stage_x - scene_x * clamped_scale,
            stage_y - scene_y * clamped_scale,
        )
    }

    pub fn center_scene_rect(
        &self,
        rect_x: f32,
        rect_y: f32,
        rect_w: f32,
        rect_h: f32,
        inset_left: f32,
        inset_top: f32,
        inset_right: f32,
        inset_bottom: f32,
    ) -> (f32, f32) {
        let usable_width = (self.viewport_w - inset_left - inset_right).max(1.0);
        let usable_height = (self.viewport_h - inset_top - inset_bottom).max(1.0);
        let center_x = rect_x + rect_w.max(1.0) * 0.5;
        let center_y = rect_y + rect_h.max(1.0) * 0.5;
        (
            usable_width * 0.5 - center_x * self.zoom,
            usable_height * 0.5 - center_y * self.zoom,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fit_to_wide_scene_uses_the_shared_two_percent_floor() {
        let camera = Camera {
            viewport_w: 976.0,
            viewport_h: 843.0,
            ..Camera::default()
        };
        let (fit_scale, _, _) = camera.fit_to_scene_bounds(
            0.0, 0.0, 32_683.0, 10_212.0, 18.0, 18.0, 0.0, 0.0, 25.0, 25.0, 85.0,
        );

        assert!(fit_scale < 0.05);
        assert!(fit_scale >= CANVAS_ZOOM_MIN_SCALE);
    }
}
