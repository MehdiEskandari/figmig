#!/usr/bin/env bash
# Repair sqlx _sqlx_migrations history when it drifts from the on-disk files.
#
# Why this exists:
#   - sqlx records SHA-384(filecontent) in _sqlx_migrations.checksum (bytea, raw 48 bytes).
#   - In dev, the row for migration 0007 was inserted with an all-zeros checksum (likely
#     from an aborted manual apply), so the migrator complains "migration N was previously
#     applied but has been modified" for every later run.
#   - We've also been applying 0008-0021 by hand with `psql -f` -- the tables exist, but
#     `_sqlx_migrations` has no rows for them, so the migrator wants to re-run them.
#
# What this does (idempotent):
#   1. For each backend/migrations/NNNN_description.sql file, compute its SHA-384.
#   2. UPSERT a row into _sqlx_migrations with version=N, description="description",
#      checksum=<raw 48 bytes>, success=true, execution_time=0, installed_on=now()
#      (preserving existing installed_on if already present).
#
# Safety:
#   - DOES NOT touch any migration .sql file.
#   - DOES NOT touch any application table; only writes to _sqlx_migrations.
#   - Re-runnable: ON CONFLICT updates the checksum/description so re-running is safe.
#
# Usage:
#   ./backend/scripts/repair_migration_history.sh
#   DATABASE_URL=postgres://figma:figma@127.0.0.1:5432/figma ./backend/scripts/repair_migration_history.sh

set -euo pipefail

# Resolve paths relative to this script so it works no matter where it's invoked from.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
MIGRATIONS_DIR="$BACKEND_DIR/migrations"

if [[ ! -d "$MIGRATIONS_DIR" ]]; then
    echo "error: $MIGRATIONS_DIR does not exist" >&2
    exit 1
fi

# Connection defaults match the dev compose stack.
DB_HOST="${PGHOST:-127.0.0.1}"
DB_PORT="${PGPORT:-5432}"
DB_USER="${PGUSER:-figma}"
DB_PASS="${PGPASSWORD:-figma}"
DB_NAME="${PGDATABASE:-figma}"

# Allow DATABASE_URL override (parse just enough to reuse with psql).
if [[ -n "${DATABASE_URL:-}" ]]; then
    # Strip scheme and parse user:pass@host:port/db
    rest="${DATABASE_URL#*://}"
    creds="${rest%@*}"
    hostpart="${rest#*@}"
    DB_USER="${creds%:*}"
    DB_PASS="${creds#*:}"
    hostport="${hostpart%%/*}"
    DB_NAME="${hostpart#*/}"
    DB_NAME="${DB_NAME%%\?*}"
    DB_HOST="${hostport%:*}"
    DB_PORT="${hostport#*:}"
    if [[ "$DB_HOST" == "$DB_PORT" ]]; then
        DB_PORT=5432
    fi
fi

export PGPASSWORD="$DB_PASS"

psql_exec() {
    psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 "$@"
}

echo "Connecting to postgres://$DB_USER@$DB_HOST:$DB_PORT/$DB_NAME"

# Make sure the table exists (sqlx normally creates it on first run).
psql_exec -q <<'SQL'
CREATE TABLE IF NOT EXISTS _sqlx_migrations (
    version BIGINT PRIMARY KEY,
    description TEXT NOT NULL,
    installed_on TIMESTAMPTZ NOT NULL DEFAULT now(),
    success BOOLEAN NOT NULL,
    checksum BYTEA NOT NULL,
    execution_time BIGINT NOT NULL
);
SQL

# Compute SHA-384 with the right tool for the platform.
sha384_of() {
    local file="$1"
    if command -v sha384sum >/dev/null 2>&1; then
        sha384sum "$file" | awk '{print $1}'
    else
        shasum -a 384 "$file" | awk '{print $1}'
    fi
}

upserted=0
for sqlfile in $(ls "$MIGRATIONS_DIR"/[0-9]*.sql | sort); do
    fname="$(basename "$sqlfile" .sql)"
    # version = leading numeric prefix without leading zeros (bigint)
    version_raw="${fname%%_*}"
    version=$((10#$version_raw))
    # description = everything after the first underscore, underscores -> spaces
    desc_slug="${fname#*_}"
    description="${desc_slug//_/ }"

    hash_hex="$(sha384_of "$sqlfile")"

    # UPSERT: keep installed_on if already set, refresh checksum + description.
    psql_exec -q <<SQL
INSERT INTO _sqlx_migrations
    (version, description, installed_on, success, checksum, execution_time)
VALUES
    ($version,
     '$(printf '%s' "$description" | sed "s/'/''/g")',
     now(),
     TRUE,
     decode('$hash_hex', 'hex'),
     0)
ON CONFLICT (version) DO UPDATE
SET description    = EXCLUDED.description,
    success        = TRUE,
    checksum       = EXCLUDED.checksum,
    execution_time = COALESCE(_sqlx_migrations.execution_time, 0);
SQL
    upserted=$((upserted + 1))
done

echo "Upserted $upserted migration history rows."

echo "Current state of _sqlx_migrations:"
psql_exec -c "SELECT version, success, description, encode(checksum, 'hex') AS checksum_hex FROM _sqlx_migrations ORDER BY version;"

echo "Done. Set DATABASE_URL privately, then run cargo run -p figma-cli -- migrate."
