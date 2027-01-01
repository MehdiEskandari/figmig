# Working on Figmig

- Start with README.md and docs/README.md. Follow the active entry point when older migration notes disagree with the implementation.
- The editor starts in apps/viewer_app/index.html. viewer-loader.js loads documents and viewer-app.js coordinates editing, rendering, local history and collaboration. Keep React presentation state separate from persisted document data.
- Use npm ci from the repository root. Run npm run start:local for a personal canvas. Shared documents require the authenticated stack. Never switch off authentication to reproduce an issue.
- For a canvas change, create a small document, exercise the affected gesture, undo and redo, then reload. Check the inspector and canvas agree. Compare the JS fallback and WASM when changing rendering.
- Run npm run build:frontends and the focused regression checks for the changed paths. Report any checks that need unavailable services, browsers or local files.
- Keep generated jobs, captures, local credentials, build output and user documents outside version control. Preserve attribution and third-party license notices.
