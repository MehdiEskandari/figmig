# Codex and staging operations

Figmig uses two deliberately separate single-machine environments. Both use
the production images and topology, but only staging may join the Cloudflare
Tunnel.

| Environment | Runtime state | Compose project | HTTPS edge | Public ingress |
|---|---|---|---|---|
| Codex/local | `.figmig-codex/` | `figmig-codex` | `127.0.0.1:9443` | Never |
| Staging | `.figmig-staging/` | `figmig-production-local` | `127.0.0.1:8443` | Cloudflare Tunnel gate |

The staging Compose project keeps its historical name so existing staging
database and object-storage volumes are reused. Credentials, TLS material,
release receipts, and tunnel configuration now live separately under
`.figmig-staging/`. On first use, the control script copies the existing
`.figmig-production/` staging credentials without deleting the old directory.

## Codex/local commands

Build the current worktree and start the isolated local stack:

```bash
npm run codex:up
```

Open `https://localhost:9443/files/`. The certificate is local and self-signed.
This environment has distinct passwords, JWT keys, issuer, Docker network,
volumes, image tag, and host port. It cannot start the public tunnel.

```bash
npm run codex:status
npm run codex:verify
npm run codex:down
```

`codex:down` preserves Codex volumes.

## Staging deployment

The normal staging command is:

```bash
npm run staging:push
```

It performs these operations in order:

1. obtains an exclusive deployment lock;
2. closes the public tunnel gate;
3. fingerprints every tracked and untracked deployable source file;
4. builds uniquely tagged release WASM, browser, backend, and converter images;
5. runs source tests, artifact-leak checks, the production runtime matrix,
   Gitleaks, Trivy, SBOM generation, and the ZAP baseline;
6. records the exact source fingerprint and Docker image IDs in an owner-only
   release receipt;
7. verifies the local HTTPS stack;
8. starts the tunnel and runs the public staging verification;
9. opens the gate only after every previous check succeeds.

Any failure leaves public ingress closed. Existing staging volumes are not
deleted. Evidence is stored under `artifacts/staging/<release-tag>/`.

For a local build/runtime iteration that deliberately skips the expensive
source/security/ZAP suites:

```bash
npm run staging:push:fast
```

A fast release always stays closed and cannot open the public gate. Run the
full `staging:push` before exposing it.

## Gate and kill switch

Close public access while keeping all staging services warm:

```bash
npm run staging:gate:close
```

Open public access only for the last fully verified image receipt:

```bash
npm run staging:gate:open
```

The tunnel defaults to Cloudflare's `auto` transport so QUIC can fall back to
HTTP/2 when the network permits only one form of outbound port `7844` traffic.
The connector's built-in DNS and transport prechecks remain enabled. Operators
may force one transport for diagnosis with `FIGMIG_TUNNEL_PROTOCOL=quic` or
`FIGMIG_TUNNEL_PROTOCOL=http2`; `FIGMIG_TUNNEL_REGION=us` is also accepted for
an explicit US-edge diagnostic. These overrides do not bypass the local,
public-runtime, login, or provider gates.

Cloudflare Tunnel requires a stable outbound TLS/QUIC path on port `7844`.
A successful TCP connect alone is insufficient: if edge TLS is reset or QUIC
streams repeatedly time out, keep the gate closed and move the connector to a
network that permits the complete transport. Do not begin a production soak
through a tunnel that merely becomes intermittently reachable.

Inspect the release, containers, and tunnel without changing them:

```bash
npm run staging:status
```

Emergency kill switch:

```bash
npm run staging:kill
```

The kill switch stops public ingress first, removes the tunnel sidecar, and
brings down staging services. PostgreSQL, Redis, NATS, MinIO, and converter-job
volumes are preserved. Start the last verified release again with:

```bash
npm run staging:up
```

No normal command removes volumes. Volume deletion remains a separate,
explicitly destructive operator action.

## CI deployment

`.github/workflows/staging-deploy.yml` is manual-only and targets a dedicated
self-hosted macOS runner labeled `figmig-staging`. Configure the GitHub
`staging` environment with required reviewers and this environment variable:

```text
FIGMIG_STAGING_ROOT=/absolute/operator/path/.figmig-staging
```

The directory must already contain the staging runtime and tunnel
configuration. Keep it outside the Actions checkout so `actions/checkout`
cannot remove operator credentials. No tunnel credential or runtime secret is
stored in GitHub or the repository. The workflow rejects fast deployments and
uses the same `staging:push` script as a local operator.

## Security boundary

The machine-readable trust-zone and control map is
`deploy/security/staging-security-map.json`. Every production gate runs
`scripts/production/verify-security-boundary.mjs`, which checks:

- exact HTTPS, WSS, and CORS origins and disabled public signup;
- independent environment and JWT identities;
- owner-only runtime state and generated secret strength;
- a Docker-internal application network;
- no published database, Redis, NATS, MinIO, API, realtime, worker, or
  converter ports;
- loopback-only nginx ingress;
- read-only, capability-dropped application containers;
- read-only key mounts;
- source-map/development-file blocking and browser security headers;
- ignored Codex/staging state directories.

The browser bundle remains inspectable even without source maps. Credentials,
authorization, rate limits, billing enforcement, and proprietary enforcement
logic must remain on the authenticated backend.
