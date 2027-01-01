# Convenience targets for backend development.
# All commands are also runnable directly via cargo / scripts/dev.sh.

.PHONY: help dev down nuke logs ps fmt fmt-check lint test check build run-api run-realtime run-worker run-converter migrate jwt-keys sqlx-prepare

help:
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "%-18s %s\n", $$1, $$2}'

dev:           ## bring up Postgres + Redis + NATS + MinIO and wait healthy
	./scripts/dev.sh up

down:          ## stop the dev stack (keeps volumes)
	./scripts/dev.sh down

nuke:          ## stop the dev stack and wipe volumes
	./scripts/dev.sh nuke

logs:          ## tail compose logs
	./scripts/dev.sh logs

ps:            ## show service status
	./scripts/dev.sh ps

fmt:           ## format every workspace crate
	cargo fmt --all

fmt-check:     ## verify formatting (CI-equivalent)
	cargo fmt --all -- --check

lint:          ## clippy with -D warnings (CI-equivalent)
	cargo clippy --workspace --all-targets --all-features -- -D warnings

test:          ## run cargo test --workspace
	cargo test --workspace --all-features

check:         ## fast cargo check across the workspace
	cargo check --workspace --all-targets

build:         ## release build of every binary
	cargo build --release --workspace

run-api:       ## run figma-api locally
	cargo run -p figma-api

run-realtime:  ## run figma-realtime locally
	cargo run -p figma-realtime

run-worker:    ## run figma-worker locally
	cargo run -p figma-worker

run-converter: ## run figma-converter locally
	cargo run -p figma-converter

migrate:       ## apply sqlx migrations to DATABASE_URL
	cargo run -p figma-cli -- migrate

jwt-keys:      ## generate ./secrets/jwt_{private,public}.pem (idempotent)
	cargo run -p figma-cli -- generate-jwt-keys --force

sqlx-prepare:  ## regenerate the .sqlx offline cache after editing queries
	cargo sqlx prepare --workspace -- --all-targets
