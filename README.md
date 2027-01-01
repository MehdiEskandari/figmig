<img src="apps/viewer_app/assets/figmig.svg" width="88" height="88" alt="Figmig logo">

# Figmig

Draw, edit and prototype in a browser. Start with a blank canvas, import a local `.fig` or `.figmig` file, or host a shared workspace on your own infrastructure.

| I want to… | Start here | What runs |
| --- | --- | --- |
| Draw on my computer | [Personal setup](#personal-setup) | Browser, local converter and JavaScript rendering fallback |
| Develop accounts and collaboration | [Full stack](#full-stack) | Rust services and local data stores |
| Host a workspace for my team | [Company deployment guide](docs/operations/company-deployment.md) | Private staging, Compose, TLS, users, backups and scaling |

Figmig is under active development. Import fidelity varies across documents. Verify a copy of a representative file before relying on a workflow. Figmig is independent of Figma.

## What you can work with

- Import local `.fig` files into a decoded manifest with extracted image and font assets.
- Explore pages and layers, select objects, and edit supported geometry, text, fills, strokes, effects, and layout properties.
- Work with components, styles, variables, vector tools, comments, and prototype controls. Coverage varies by feature and import.
- Use account and file-management interfaces, document permissions, and realtime collaboration with the backend running.
- Inspect and develop the renderer through feature inventories, visual audits, and the supported JavaScript engine fallback.

## Personal setup

Use Git, Node.js 24 with npm, Python 3.10+ available as `python3`, and a browser with WebGL2. Use macOS, Linux or WSL. The personal editor runs without Docker, Rust or an account.

```bash
git clone https://github.com/MehdiEskandari/figmig.git
cd figmig
npm ci
npm run start:local
```

Open [Figmig on your computer](http://127.0.0.1:8123/design/). Keep the terminal open while editing.

1. Choose **Open local draft** for a blank canvas or to resume your browser draft. To import a design, choose a file and click **Import file**.
2. Press **R** and drag to draw a rectangle. Select it, change its width or fill, and try **Cmd+Z** on macOS or **Ctrl+Z** on Windows and Linux.
3. Press **T** and click the canvas to add text. Switch back to the selection tool with **V**. Reload the page to check that your draft reopens.

Stop the server with **Ctrl+C**. Next time, run `npm run start:local` from the same directory. To use another port, run `npm run start:local -- --port 8124` and change the address accordingly.

### Connect an AI client with MCP

Keep the editor running and start `npm run start:agents` in a second terminal. Open a design, then point your MCP client at the [bundled Figmig server](plugins/figmig-codex/scripts/mcp-server.mjs). You can inspect layers and variables, get Dev Mode code, capture a specific layer and apply edits with undo support.

The [MCP setup and tool guide](docs/operations/figmig-mcp.md) includes the client configuration, a first read, an edit example, and recovery steps for interrupted commands. The bridge is optional and intended for a trusted local machine.

### Where your work lives

- Local edits use browser storage. Return to the same browser profile, host, port and document URL. Keep a separate backup before clearing site data or changing machines.
- Imported documents and assets are written to `apps/converter_app/jobs/<job-id>/`. Preserve the original file and bookmark the imported design URL. Git ignores these folders.
- Local editing binds to `127.0.0.1`. Keep this process private. For collaboration, use the authenticated stack below. Imports may retrieve missing public image assets over the network.

### Troubleshooting

| Symptom | Action |
| --- | --- |
| Redirect to sign-in | Start with `npm run start:local` and open `/design/` without a shared document ID. |
| Port already in use | Use the alternate port above or stop the other local instance. |
| Decoder reports missing Zstandard support | Check `node --version`, switch to Node.js 24 and run `npm ci` again. |
| Blank or slow canvas | Check browser hardware acceleration and WebGL2. Try the optional WASM build below. |
| Import fails | Retain the original. Check the converter terminal and try a small file to separate an installation problem from a document-specific error. |

### Build the Rust/WASM engine

Install a stable Rust toolchain and `wasm-pack`, then run:

```bash
npm run check:engine
npm run build:engine
```

The build writes to `apps/viewer_app/engine/pkg/`. Without a compatible WASM package, the viewer uses its JavaScript mock bridge; Rust-owned queries and performance are unavailable. Add `?figmaViewerEngine=mock` to the design URL to explicitly exercise that fallback.

## Full stack

For a private team server, follow the [company deployment guide](docs/operations/company-deployment.md). It covers disposable staging, private HTTPS, account provisioning, health checks, backups, upgrades and limits of a single host. Review [component licensing](#license) before deployment.

### Development stack

Accounts, authenticated file management, permissions, and shared editing require the Rust backend plus PostgreSQL, Redis, NATS, and S3-compatible storage (MinIO locally).

For local development, install Rust, Docker with Compose, and Node.js 24, then prepare the development infrastructure:

```bash
cp backend/.env.example backend/.env
docker compose -f backend/docker-compose.yml up -d
npm run start:all
```

`start_all.sh` builds missing or changed backend binaries, generates local JWT keys, runs migrations, starts backend services and the viewer, and checks service health. The launcher has macOS/Homebrew-specific service support; other environments may require adapting service paths. See [installation notes](docs/operations/installation.md), [backend environment settings](backend/.env.example), and the [Compose configuration](backend/docker-compose.yml).

| Route / service | Local address |
| --- | --- |
| Design editor | http://127.0.0.1:8123/design/ |
| Files browser | http://127.0.0.1:8123/files/ |
| Login | http://127.0.0.1:8123/login/ |
| Invitations | http://127.0.0.1:8123/invite/ |
| API | http://127.0.0.1:8080/readyz |
| Realtime | http://127.0.0.1:8081/readyz |
| Worker | http://127.0.0.1:8082/readyz |
| Rust converter | http://127.0.0.1:8083/healthz |
| MinIO console | http://127.0.0.1:9001/ |

Optional providers such as email, SMS, and agent integrations need their own configuration. The example credentials are for local development. Before exposing a deployment, configure real secrets, origins, storage access, and TLS; follow the [local production gate](docs/operations/local-production-gate.md). Keep `.env` files, private keys, tokens, and user documents out of commits.

## Development

Install dependencies from the repository root; npm workspaces share the lockfile.

```bash
npm run dev:files
npm run dev:auth
npm run dev:editor
```

Run the watcher for the frontend you are changing alongside the local converter server. Existing routes remain `/files/`, `/login/`, `/invite/`, and `/design/`.

| Command | Purpose |
| --- | --- |
| `npm run build:frontends` | Type-check and build frontend workspaces |
| `npm run test:editor:unit` | Run editor checks without the browser-only portal suite |
| `npm run test:editor:react` | React editor migration and behavior contracts |
| `npm run test:viewer-render` | Viewer rendering regressions |
| `npm run test:realtime` | Realtime integration contracts |
| `npm run test:decoder` | Decode known `.fig` fixtures |
| `npm run test:split` | Converter-to-manifest smoke checks |
| `npm run test:editor:browser` | Build Editor and run browser checks |
| `npm test` | Aggregate regression suite |

Some suites need Chrome, loopback ports, backend services or private design files. The editor runner reports unavailable local fixtures as skipped. `npm run test:designs` explicitly requires local decoder and split-flow inputs. The repository excludes private design samples.

For visual comparisons, feature inventories, selection/hover audits, and page sweeps, see [render regression audits](docs/render-regression-audits.md).

## Architecture

| Path | Responsibility |
| --- | --- |
| `apps/viewer_app/` | Editor shell, React UI, document state, rendering orchestration, and engine host |
| `apps/files_app/` | React/TypeScript files browser |
| `apps/login_app/`, `apps/invite_app/` | Account and invitation entry routes |
| `apps/converter_app/` | Python upload service and manifest pipeline |
| `parse_canvas.cjs`, `figma9.py` | Binary decoding and shared conversion helpers |
| `engine/` | Rust/WASM camera math, queries, and GPU command generation |
| `backend/` | Rust API, realtime, workers, storage, and migrations |
| `packages/` | Shared UI, design tokens, and session helpers |
| `scripts/` | Builds, regression checks, browser tests, and audits |
| `docs/` | Architecture, migration evidence, and operations guides |

The import pipeline produces a manifest consumed by the viewer. JavaScript prepares scene snapshots, and the engine processes drawing commands and interaction queries. WebGL2 handles eligible content; raster and DOM owners cover other document visuals and transient editors. Both the WASM and mock paths are supported.

The frontend is being migrated into React with typed feature boundaries and Zustand presentation stores. The document engine remains authoritative for document state. See the [frontend inventory](docs/frontend-react-inventory.md) for migration scope and remaining work.

### Standalone export

The older one-shot converter is still available:

```bash
./view_fig.sh "MyFile.fig"
```

It emits a standalone viewer folder. The split converter/viewer is the primary development flow.

## Contributing

Report bugs through [GitHub Issues](https://github.com/MehdiEskandari/figmig/issues). Focused pull requests are welcome.

For a bug, include reproduction steps, expected and actual behavior, browser/OS, and a screenshot when useful. Attach a minimal design only if you have permission to share it. For rendering changes, identify the current paint owner and verify the affected case in both WASM and mock runtimes. Run the relevant tests and frontend builds, and describe any checks you could not run.

## License

The repository includes an [ISC license](LICENSE). Two components have different declarations. The [backend manifest](backend/Cargo.toml) says `Proprietary` and the [macOS core](platforms/macos/Core/Cargo.toml) says `UNLICENSED`. Confirm permission with the maintainer before deploying or redistributing those components.

Bundled fonts and third-party software retain their respective licenses. Imported designs remain the property of their owners.
