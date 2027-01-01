Build output for the Rust/WASM viewer engine belongs in `apps/viewer_app/engine/pkg`.

From the repo root:

- `npm run build:engine`
- `npm run check:engine`

Until that package exists, `apps/viewer_app/engine-host.js` falls back to a JS mock bridge that keeps the WebGL host and camera path working.
