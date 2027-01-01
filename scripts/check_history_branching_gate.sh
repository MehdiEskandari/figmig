#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

node --check apps/viewer_app/viewer-app.js
node --check apps/viewer_app/viewer-loader.js
node --check apps/viewer_app/realtime-codec.js
node --check apps/viewer_app/realtime-sync.js

node --test \
  apps/viewer_app/viewer-app/branch-reviewers.test.mjs \
  apps/viewer_app/viewer-app/branching-contract.test.mjs \
  apps/viewer_app/viewer-app/history-branching-backend-contract.test.mjs \
  apps/viewer_app/viewer-app/server-version-mutations.test.mjs \
  apps/viewer_app/viewer-app/server-version-preview.test.mjs \
  apps/viewer_app/viewer-app/version-history-contract.test.mjs

npm run test:realtime

export DATABASE_URL="${DATABASE_URL:-postgres://figma:figma@127.0.0.1:5432/figma}"
export REDIS_URL="${REDIS_URL:-redis://127.0.0.1:6379}"
export SQLX_OFFLINE="${SQLX_OFFLINE:-true}"

(
  cd backend
  ../scripts/run-with-rustup.sh cargo test \
    -p figma-api \
    --test document_versions \
    --test history_branching \
    --test ops \
    -- \
    --test-threads=1
  ../scripts/run-with-rustup.sh cargo test -p figma-realtime --no-run
  ../scripts/run-with-rustup.sh cargo fmt --all -- --check
)

git diff --check -- \
  apps/viewer_app/viewer-app.js \
  apps/viewer_app/viewer-loader.js \
  apps/viewer_app/realtime-codec.js \
  apps/viewer_app/realtime-sync.js \
  apps/viewer_app/viewer-app/branch-reviewers.js \
  apps/viewer_app/viewer-app/server-version-mutations.js \
  apps/viewer_app/viewer-app/server-version-preview.js \
  backend/crates/figma-api \
  backend/crates/figma-protocol \
  backend/crates/figma-realtime \
  backend/migrations/0054_history_branching.sql
