# Frontend ownership

Figmig uses npm workspaces for its React interfaces. Presentation state lives in
app-owned Zustand stores; document records, history, permissions, persistence,
and realtime remain owned by the document engine and backend.

## Applications

| Application | Entry | Build command |
| --- | --- | --- |
| Files | `apps/files_app/src/main.tsx` | `npm run build:files` |
| Auth and invitations | `apps/login_app/src/main.tsx` | `npm run build:auth` |
| Editor | `apps/viewer_app/src/main.tsx` | `npm run build:editor` |

Run `npm run build:frontends` to type-check and build all three applications.
Shared primitives and tokens live in `packages/ui` and `packages/design-tokens`.

## Editor boundaries

- `src/main.tsx` mounts React hosts and exposes their UI bridge methods.
- `src/features/` contains typed presentation stores, controllers, and adapters.
- `src/components/` contains React controls and composed interfaces.
- `viewer-app.js` and `viewer-app/` retain document commands and integration.
- `viewer-loader.js` loads manifests and authenticated documents.
- `engine-host/`, `scene-graph.js`, and `engine/` own rendering integration and queries.

React interfaces cover menus, Layers, Assets, comments, sharing, toolbars,
Inspector sections, style and variable editors, prototype controls, Motion,
and Dev Mode. An interface being mounted does not establish complete behavior,
rendering parity, production readiness, or realtime acceptance.

When changing a surface, follow its imports from `src/main.tsx`, inspect the
feature's adapter and neighboring tests, and retain one owner for each visible
control. Keep canonical document records out of presentation stores.

## Verification

```bash
npm run build:frontends
npm run test:editor:react
node --test apps/viewer_app/active-module-graph.test.mjs
```

Browser checks and imported-document regressions may require local fixtures,
Chrome, and running services. See [testing and validation](operations/testing-and-validation.md)
and [render regression audits](render-regression-audits.md).

Temporary migration reports, captured screenshots, logs, and before/after source
copies belong in ignored `artifacts/` or `work/` directories. Keep durable
ownership and setup guidance in the existing documentation; Git history retains
previous implementation reports.
