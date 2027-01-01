# Run Figmig on a company network

Start with a single-host pilot using synthetic documents. The [Compose stack](../../deploy/production/compose.yml) runs the editor behind Nginx, a Rust API, realtime service and worker, the Python/Node converter, PostgreSQL, Redis, NATS JetStream, MinIO and Prometheus. It includes database migrations and private bucket initialization. Your team provides private DNS, trusted TLS, access controls, backups and recovery. The stack has a single point of failure at the host.

## Start isolated staging

Use a clean checkout of the intended release on a dedicated host. Install Docker with Compose v2, Node.js 24, npm, Git, Bash, OpenSSL, `strings`, Rustup, `wasm-pack` 0.15.0 and Binaryen (`wasm-opt`). Builds fetch packages and container images. For an offline network, prepare artifacts and dependencies on an approved build host first.

Run from the repository root in one Bash session. Use a fresh staging directory and project name to keep credentials and volumes separate from existing installations.

```bash
rustup toolchain install 1.91.1 --profile minimal
rustup target add --toolchain 1.91.1 wasm32-unknown-unknown
npm ci --ignore-scripts

export FIGMIG_PRODUCTION_ROOT="$PWD/.figmig-staging"
export FIGMIG_COMPOSE_PROJECT=figmig-company-pilot
export FIGMIG_JWT_ISSUER=figmig-company-pilot
export FIGMIG_IMAGE_TAG="$(git rev-parse --short=12 HEAD)"
export FIGMIG_ENGINE_PKG="$FIGMIG_PRODUCTION_ROOT/engine-pkg"
./scripts/production/setup-local.sh

figmig_pilot_compose() {
  docker compose --project-name "$FIGMIG_COMPOSE_PROJECT" \
    --env-file "$FIGMIG_PRODUCTION_ROOT/runtime.env" \
    -f deploy/production/compose.yml "$@"
}

./scripts/production/build-engine.sh
node scripts/production/build-web.mjs
npm run production:verify
figmig_pilot_compose config --quiet
figmig_pilot_compose build --pull
figmig_pilot_compose up -d --wait --wait-timeout 420
figmig_pilot_compose ps --all
curl --fail --cacert "$FIGMIG_PRODUCTION_ROOT/tls/tls.crt" https://localhost:8443/health
```

Expect `migrate` and `minio-bootstrap` to exit successfully and the long-running services to be healthy. The public `/health` response checks Nginx only. API `/readyz` and realtime `/ops/realtime/readyz` require the deployment bearer token. Keep that token in the monitoring system.

Public signup defaults to off. Create a test account from an interactive terminal and enter the password at the prompt. The CLI marks the email verified, so check the identity first. This command creates a user without granting administrator privileges.

```bash
figmig_pilot_compose exec figma-api figma-cli create-user \
  --email pilot@example.com --display-name "Pilot User"
```

## Connect a private company hostname

The only published port binds to `127.0.0.1:8443` by default. Keep it there. Use a same-host reverse proxy reachable only from the company network or VPN. Serve a trusted HTTPS certificate, verify the upstream certificate, preserve the original host and support WebSocket upgrades on `/ws`. Strip untrusted Cloudflare forwarding headers. Keep operational routes restricted to operators. No tunnel is required.

For staging, replace the example hostname with your private DNS name and recreate the affected containers.

```bash
./scripts/production/configure-public-origin.sh https://design.example.com
figmig_pilot_compose up -d --wait --wait-timeout 420
```

This updates the base URL, CORS origin and both realtime URLs in `runtime.env`. It also disables public signup and email verification. The application network is internal and email defaults to logging. Before relying on invitations or password resets, configure a company-approved mail relay, allow the necessary network path and test delivery. Restrict access to logs.

Sign in at `/login/`, import a sample through `/files/`, edit it in two sessions and reload. Confirm an unauthorized user cannot view the file. Check sharing, revocation, export and reconnect behavior before admitting staff.

## Operate and update

- **Production configuration.** Keep a separate project, runtime directory and volumes. The [local setup script](../../scripts/production/setup-local.sh) generates disposable credentials and a short-lived self-signed certificate. Provision fresh secrets, JWT keys and managed TLS using the filenames and variables in Compose. Include `prometheus.yml` in the runtime directory. Keep private keys readable only by the required service identities. Keep the settings master key recoverable and outside Git.
- **Backups.** Pause writes and drain jobs. Take coordinated PostgreSQL, MinIO and converter job backups. Include Redis and NATS persistence in the recovery plan. Store encrypted copies off-host with the matching configuration and keys. Restore into an isolated project and verify real document opening, assets and permissions. Avoid `docker compose down -v` on retained data.
- **Upgrades.** Rehearse each revision in staging. Retain the previous images and take a verified backup before migrations. Rebuild with a new image tag, repeat the health and editing checks, then reopen access. A schema change can require restoring matching data as well as images.
- **Capacity.** Measure concurrent editing, import memory, worker backlog, disk use and reconnect latency. Compose assigns a fixed realtime node ID and uses a local converter volume. Plan routing, unique node identities and shared storage before adding replicas. See [collaboration qualification](collaboration-production-qualification.md) and the [local release checks](local-production-gate.md).
