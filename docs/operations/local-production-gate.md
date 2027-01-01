# Local production gate

This gate builds and tests the same browser artifact and container images that
are intended for production. It runs the complete service topology on one
machine behind HTTPS, with only the HTTPS edge port published to localhost.

The primary command is:

```bash
npm run production:gate
```

For the operational separation between Codex/local development and the public
staging tunnel, including deploy, gate, and kill-switch commands, see
[`staging-operations.md`](staging-operations.md).

A pass means the source tests, release build, artifact-leak checks, isolated
runtime, security headers, API proxy, TLS, secret scan, vulnerability scan,
container scan, SBOM generation, and OWASP ZAP passive baseline all passed.

## Prerequisites

- Docker Desktop or Docker Engine with Compose v2
- Node.js 24 and npm
- Rustup/Cargo; the backend is pinned to Rust 1.91.1
- `wasm-pack` 0.15
- Binaryen (`wasm-opt`)
- OpenSSL and `strings`
- At least 8 GB available to Docker; the first build downloads all images and
  Rust dependencies

Example macOS setup:

```bash
brew install rustup-init wasm-pack binaryen openssl
rustup-init
rustup toolchain install 1.91.1 --profile minimal --component rustfmt --component clippy
rustup target add --toolchain 1.91.1 wasm32-unknown-unknown
npm ci --ignore-scripts
```

Install Node.js 24 with your preferred version manager or the official Node.js
installer before running `npm ci`.

Docker Desktop must be running before the gate starts. On Linux, install the
equivalent packages with the system package manager and ensure the current user
can run `docker info` without an interactive prompt.

## What the gate does

1. Generates disposable local passwords, JWT keys, and a self-signed TLS
   certificate under `.figmig-production/`. This directory is ignored by Git.
2. Runs JavaScript/Python tests, production dependency audit, engine tests, and
   the complete backend workspace tests against disposable loopback-only
   PostgreSQL, Redis, NATS, and MinIO services.
3. Rebuilds release WASM with path remapping, size optimization, and debug
   stripping.
4. bundles and minifies the browser applications into `dist/web/` with source
   maps disabled and production-only dead-code elimination enabled.
5. Rejects source maps, source declarations, tests, docs, local filesystem
   paths, debug globals, audit switches, inline executable scripts, and obvious
   secrets in the browser artifact.
6. Builds pinned, multi-stage production images. The web image contains only
   `dist/web/`, nginx configuration, and runtime TLS mounting points.
7. Starts PostgreSQL, authenticated Redis, authenticated NATS JetStream,
   private MinIO buckets, migrations, API, realtime, worker, converter, and the
   nginx edge on an internal Docker network.
8. Verifies live routes, CSP and other security headers, TLS, WASM MIME type,
   authentication enforcement, forbidden-file 404s, the absence of source
   leakage in every shipped script, and a real `.fig` upload-to-manifest round
   trip through the HTTPS edge.
9. Runs Gitleaks, Trivy filesystem/image scans, creates CycloneDX SBOMs, and
   runs the OWASP ZAP passive baseline against the live HTTPS container.

The stack is removed after the run. Database/object-store volumes are retained
so local data is not destroyed. Set `FIGMIG_KEEP_STACK=1` to leave the stack up.

## Useful modes

Build and verify only the browser release artifact:

```bash
npm run production:build
npm run production:verify
```

Start a faster production-like runtime while iterating, leaving it running:

```bash
FIGMIG_RUN_SOURCE_TESTS=0 \
FIGMIG_RUN_SECURITY_SCANS=0 \
FIGMIG_RUN_ZAP=0 \
FIGMIG_KEEP_STACK=1 \
npm run production:gate
```

Open:

```text
https://localhost:8443/files/
```

The local certificate is intentionally self-signed, so a browser warning is
expected. Never reuse this generated certificate or any value from
`.figmig-production/runtime.env` on a real server.

`FIGMIG_PUBLIC_BASE_URL` in that environment file is the authoritative public
origin used in generated converter URLs. The local setup writes
`https://localhost:8443` (or the selected local HTTPS port). On a real server,
set it to the externally reachable HTTPS origin, such as
`https://figmig.example`, before starting any service. Never set it to an
internal container hostname or loopback address.

Inspect and stop the retained stack:

```bash
docker compose \
  --env-file .figmig-production/runtime.env \
  -f deploy/production/compose.yml ps

docker compose \
  --env-file .figmig-production/runtime.env \
  -f deploy/production/compose.yml down --remove-orphans
```

## Public staging through Cloudflare Tunnel

Use `staging.figmig.com` for public-device staging. The tunnel is the only
public ingress; PostgreSQL, Redis, NATS, MinIO, the API, realtime, worker, and
converter remain on private Docker networks.

First configure the runtime-generated links, CORS allowlist, and realtime URLs:

```bash
npm run staging:configure
docker compose \
  --env-file .figmig-production/runtime.env \
  -f deploy/production/compose.yml up -d --force-recreate
```

The command updates only these non-secret entries in the ignored runtime file:

```dotenv
FIGMIG_PUBLIC_BASE_URL=https://staging.figmig.com
CORS_ALLOWED_ORIGINS=https://staging.figmig.com
FIGMA_REALTIME_WS_URL=wss://staging.figmig.com/ws
FIGMA_REALTIME_PUBLIC_WS_URL=wss://staging.figmig.com/ws
```

Create a named Cloudflare Tunnel, route `staging.figmig.com` to it, and keep its
credential JSON under the user-level `.cloudflared` directory. Copy
`deploy/production/cloudflared.example.yml` to
`.figmig-production/cloudflared/config.yml`, then replace the tunnel UUID. The
container configuration uses `/etc/cloudflared/credentials.json` and
`/etc/cloudflared/tls.crt`; do not put host paths or credential contents in the
repository. Keep the final catch-all rule so unconfigured hostnames fail
closed.

Install the checksum-verified Cloudflare binary for Docker's architecture and
start the hardened tunnel sidecar:

```bash
npm run staging:tunnel:install
npm run staging:tunnel:start

docker inspect figmig-staging-tunnel \
  --format 'status={{.State.Status}} health={{.State.Health.Status}} restarts={{.RestartCount}}'
```

The sidecar joins only the production edge network, trusts the generated local
certificate, drops Linux capabilities except the one needed by its loopback
DNS bridge, uses a read-only root filesystem, and checks cloudflared's own
`/ready` endpoint. Its loopback-only DNS-over-HTTPS bridge avoids VPN DNS
interception of Cloudflare tunnel service records. QUIC is the default because
some VPN paths block the tunnel's HTTP/2 edge connection.

Keep the HTTPS port bound to `127.0.0.1`; the sidecar reaches the nginx service
over Docker's private edge network. Do not publish any internal service port.
Protect the public hostname with Cloudflare Access or Figmig invite-only
authentication before sharing it. If a local VPN proxies browser traffic,
create a narrow direct/bypass rule for `staging.figmig.com` rather than
disabling the VPN globally.

After the tunnel and DNS record are active, run the same live runtime checks
against the public hostname:

```bash
npm run staging:verify
```

This checks trusted external HTTPS routes, security headers, forbidden-file
404s, the absence of source/debug markers in shipped assets, API enforcement,
WASM delivery, the WebSocket upgrade, CORS allow/deny behavior, disabled public
signup, and a real converter round trip. It also verifies that generated
manifest links use the staging origin. The public smoke test uses a smaller
valid fixture to remain reliable over tunnels; the local gate still uses the
larger `AntDesignsystem.fig` fixture.

Stop only the public tunnel without stopping the local stack:

```bash
docker stop figmig-staging-tunnel
```

To reset all local production data, explicitly add `--volumes` to the `down`
command. That is destructive and removes the local PostgreSQL, Redis, NATS,
MinIO, and converter-job volumes.

## Evidence and failure diagnosis

Reports are written to `artifacts/production-gate/`, including:

- `web-build.json` and `web-verification.json`
- `runtime-verification.json`
- `compose-ps.txt`
- Gitleaks and Trivy JSON reports
- CycloneDX SBOMs for each application image
- ZAP HTML, Markdown, and JSON reports
- `production-gate-result.json` after a complete pass

If a runtime step fails, Compose status and logs are captured automatically.
The command exits nonzero on any failing gate, so the same script is suitable
for local use and CI.

## CI

`Editor checks` (`.github/workflows/editor.yml`) runs on pull requests, pushes
to `main`, and manual dispatch. It builds the frontend workspaces and tests
authentication, file management, agents, MCP and the editor. The editor unit
runner reports skipped local design fixtures and the browser-only portal suite.
If the MCP bundle differs from its source, run `npm run build:figmig-codex-plugin`
and commit the updated bundle with the source change.

The disposable gate and its Compose stack pin the [Coollabs build of MinIO](https://github.com/coollabsio/minio/pkgs/container/minio)
by its multi-platform digest for Linux AMD64 and ARM64. This third-party build
uses `RELEASE.2025-10-15T17-29-55Z`, which includes the
[restricted-session security fix](https://github.com/minio/minio/security/advisories/GHSA-jjjj-jwhf-8rgr).
Docker runs `mc ready local` with a three-second timeout. The same image
supplies `mc` for bucket initialization. Keep this frozen release isolated
to testing and use a maintained object store for live deployments.

Before a release, open **Actions → Production gate → Run workflow** and choose
the release ref. This manual workflow (`.github/workflows/production-gate.yml`)
runs the source and backend integration tests, then calls the same
`scripts/production/production-gate.sh` used locally. The runtime job attempts
to upload evidence even if the gate fails.

Do not duplicate release logic in the workflow. Change the scripts or Compose
definition so local and CI behavior remain identical.

## Source-code protection boundary

The gate proves that production does not serve source maps, readable source
trees, tests, declarations, docs, local build paths, or development debug APIs.
nginx also returns 404 for those file classes as defense in depth.

Browser-executed code can never be completely secret: the browser must receive
the minified JavaScript and WASM to run it, and a determined person can inspect
or reverse engineer those bytes. Never put secrets, authorization decisions,
billing enforcement, provider credentials, private keys, or uniquely valuable
business logic in browser code. Keep those on the authenticated backend.

## Difference from a real server

The local gate intentionally matches release artifacts, images, configuration
shape, service dependencies, network isolation, HTTPS behavior, and security
checks. It does not simulate cloud load balancers, DNS, a trusted public
certificate, external email/SMS providers, multi-host failover, off-site
backups, WAF rules, or production observability. Those remain deployment and
operations gates outside this local single-host environment.
