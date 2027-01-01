use std::io;
use std::path::PathBuf;

use anyhow::{anyhow, Context};
use clap::{Parser, Subcommand};
use figma_auth::Argon2idHasher;
use figma_crdt::{DocStore, S3PgDocStore};
use figma_storage::{pg, redis as redis_storage, s3, PgConfig, RedisConfig, S3Config};
use rsa::pkcs8::{EncodePrivateKey, EncodePublicKey, LineEnding};
use rsa::{RsaPrivateKey, RsaPublicKey};
use uuid::Uuid;
use yrs::updates::decoder::Decode;
use yrs::{Doc, GetString, ReadTxn, StateVector, Text, Transact, Update, WriteTxn};

const SERVICE: &str = "figma-cli";

#[derive(Parser, Debug)]
#[command(name = "figma-cli", about = "Admin tooling for the Figmig backend.")]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand, Debug)]
enum Command {
    /// Print version and exit.
    Version,

    /// Apply pending SQL migrations against `DATABASE_URL`.
    Migrate,

    /// Create a user. There is no public registration endpoint in MVP M1, so
    /// the first user (and any test fixtures) are seeded with this command.
    ///
    /// Password is prompted from the terminal unless `--password` or
    /// `--password-stdin` is provided.
    CreateUser {
        #[arg(long)]
        email: String,
        #[arg(long, alias = "name")]
        display_name: String,
        #[arg(long)]
        avatar_url: Option<String>,
        /// Pass the password inline. Omit to be prompted (hidden input).
        #[arg(long, conflicts_with = "password_stdin")]
        password: Option<String>,
        /// Read one password line from stdin. This avoids exposing the secret
        /// in shell history or the process argument list during provisioning.
        #[arg(long, conflicts_with = "password")]
        password_stdin: bool,
    },

    /// Prompt for one secret twice and print an Argon2id PHC hash.
    /// Intended for product-admin credential provisioning; plaintext is
    /// never written to disk or included in process arguments.
    HashSecret {
        /// Human-readable prompt label.
        #[arg(long, default_value = "secret")]
        label: String,
        /// Minimum accepted character count.
        #[arg(long, default_value_t = 8)]
        min_length: usize,
    },

    /// Generate an RS256 keypair for local dev and write to
    /// `./secrets/jwt_private.pem` + `./secrets/jwt_public.pem`.
    GenerateJwtKeys {
        #[arg(long, default_value = "./secrets")]
        out_dir: PathBuf,
        #[arg(long, default_value_t = 2048)]
        bits: usize,
        /// Overwrite existing files instead of failing.
        #[arg(long)]
        force: bool,
    },

    /// Seed a new document with a single text page so we can poke the
    /// persistence layer. Uses the `DocStore` end-to-end: PG insert +
    /// `append_update` for the initial Yrs payload + optional snapshot.
    SeedDoc {
        #[arg(long)]
        workspace: Uuid,
        #[arg(long)]
        owner_user_id: Uuid,
        #[arg(long, default_value = "Untitled")]
        name: String,
        #[arg(long, default_value = "page-1")]
        page: String,
        /// Initial text content for `page.text`.
        #[arg(long, default_value = "hello figma")]
        text: String,
        /// Take a snapshot at the end so cold-open is a single GET.
        #[arg(long)]
        snapshot: bool,
    },

    /// Idempotently populate the dev database with a "Demo Workspace" full of
    /// sample users, projects, documents, and drafts. Safe to run repeatedly
    /// on a fresh checkout — uses deterministic UUIDv5 ids so re-runs see
    /// every row as already-present.
    Seed,

    /// Read-only consistency check across the database. Reports any rows that
    /// violate cross-table invariants (orphans, members of deleted users,
    /// stuck jobs, etc.). Exits 1 if any check finds issues. Fixes nothing.
    Verify,

    /// Print one row per table with row counts and a small set of aggregate
    /// stats (live/deleted splits, unread notifications, snapshot storage,
    /// etc.). Read-only; runs one `SELECT COUNT(*) ...` per table.
    Stats,

    /// Hit the API's `/healthz/deep` endpoint and print a per-dependency
    /// status table. Useful for runbooks / quick smoke checks against a
    /// running figma-api binary.
    ///
    /// Exit codes: 0 (`ok`), 1 (`degraded`), 2 (`fail` or HTTP non-2xx),
    /// 3 (network/transport error).
    Health {
        /// Base URL of the API. The CLI appends `/healthz/deep`.
        #[arg(long, default_value = "http://127.0.0.1:8080")]
        url: String,
    },

    /// Print the most recent `workspace_audit_log` rows in a compact table.
    /// Useful for spot-checking that admin actions are being recorded.
    AuditTail {
        /// Optional workspace UUID. When omitted, rows from all workspaces
        /// are interleaved in `created_at DESC` order.
        workspace_id: Option<Uuid>,
        /// Maximum number of rows to print. Defaults to 50.
        #[arg(long, default_value_t = 50)]
        limit: i64,
        /// Optional `action` filter (exact match, e.g. `document.created`).
        #[arg(long)]
        action: Option<String>,
    },

    /// Permanently delete documents that have been in the trash
    /// (`deleted_at IS NOT NULL`) for longer than `--older-than` days.
    /// FK cascades clean up snapshots, ACLs, comments, etc.
    ///
    /// Use `--dry-run` to preview without deleting.
    Purge {
        /// Minimum age (in days, measured from `deleted_at`) before a
        /// trashed document becomes eligible for permanent deletion.
        #[arg(long, default_value_t = 90)]
        older_than: i64,
        /// Print what would be deleted without actually deleting anything.
        #[arg(long, default_value_t = false)]
        dry_run: bool,
    },

    /// Print the runtime configuration that the backend reads from the
    /// environment: DB / Redis / NATS / S3 / JWT env vars, plus feature
    /// flags and realtime cleanup intervals. Secrets (passwords in DSN
    /// URLs) are redacted to `****` before printing.
    ShowConfig,

    /// Dump an entire workspace's data to a JSON file for ops / migration
    /// use cases (no API round-trip). Reads from PG only — no S3, no
    /// Redis. Includes the workspace row, member list, projects,
    /// documents (with tags + snapshot count + storage bytes) and the
    /// last 200 audit-log entries.
    ///
    /// Exits 1 with "Workspace not found." if `--workspace` does not
    /// exist in the database.
    BackupDump {
        /// Workspace UUID to dump.
        #[arg(long)]
        workspace: Uuid,
        /// Output file path. Defaults to
        /// `backup-<workspace_short_id>-<YYYY-MM-DD>.json` in the
        /// current working directory.
        #[arg(long)]
        out: Option<PathBuf>,
    },

    /// Validate a `backup-dump` JSON file for structural correctness
    /// and cross-reference integrity. Read-only — never touches PG /
    /// Redis / S3. Prints a one-line summary plus any error / warning
    /// details, exits 1 on hard errors, 0 otherwise.
    ///
    /// See `backup_dump` for the producer side. The validator pins
    /// `schema_version == 1`; bump both sides together when the shape
    /// changes.
    ValidateBackup {
        /// Path to a JSON file produced by `figma-cli backup-dump`.
        #[arg(long)]
        file: PathBuf,
    },
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    figma_observability::init_tracing(SERVICE);
    match Cli::parse().command {
        Command::Version => {
            println!("{SERVICE} {}", env!("CARGO_PKG_VERSION"));
            Ok(())
        }
        Command::Migrate => migrate().await,
        Command::CreateUser {
            email,
            display_name,
            avatar_url,
            password,
            password_stdin,
        } => create_user(email, display_name, avatar_url, password, password_stdin).await,
        Command::HashSecret { label, min_length } => hash_secret(&label, min_length),
        Command::GenerateJwtKeys {
            out_dir,
            bits,
            force,
        } => generate_jwt_keys(&out_dir, bits, force),
        Command::SeedDoc {
            workspace,
            owner_user_id,
            name,
            page,
            text,
            snapshot,
        } => seed_doc(workspace, owner_user_id, name, page, text, snapshot).await,
        Command::Seed => seed_dev_dataset().await,
        Command::Verify => verify_db_consistency().await,
        Command::Stats => stats().await,
        Command::Health { url } => health(url).await,
        Command::AuditTail {
            workspace_id,
            limit,
            action,
        } => audit_tail(workspace_id, limit, action).await,
        Command::Purge {
            older_than,
            dry_run,
        } => purge_trashed_documents(older_than, dry_run).await,
        Command::ShowConfig => {
            show_config();
            Ok(())
        }
        Command::BackupDump { workspace, out } => backup_dump(workspace, out).await,
        Command::ValidateBackup { file } => validate_backup(&file),
    }
}

/// `figma-cli show-config` — dump the runtime configuration the backend
/// reads from the process environment. Read-only, never touches PG /
/// Redis / S3 / NATS. Useful for runbooks and "is this what we think
/// it is?" sanity checks before bringing up a fresh API binary.
///
/// Secrets are redacted before printing:
///   * For DSN URLs (postgres://, postgresql://, redis://, rediss://,
///     amqp://, nats://) the `user:password@host` segment is rewritten
///     to `user:****@host`. URLs without a password are left alone.
///   * Any value containing the literal substrings `password=` or
///     `secret=` has the run-on token after the `=` rewritten to
///     `****` (covers Postgres keyword-style DSNs and ad-hoc
///     `secret=...` envs).
///   * Bare strings (no DSN, no password=/secret= marker) are NOT
///     redacted — JWT issuer/audience, bucket names, region, etc.
fn show_config() {
    // Helper closure: read env var, render `(unset)` when missing, and
    // redact secrets according to the rules in the doc-comment above.
    let read = |name: &str| -> String {
        match std::env::var(name) {
            Ok(v) if v.is_empty() => "(unset)".to_string(),
            Ok(v) => redact_secret(&v),
            Err(_) => "(unset)".to_string(),
        }
    };

    // File-presence check for JWT key paths. We don't read the file —
    // we just stat() it so an operator can see whether the path
    // resolves to anything on disk without leaking key material.
    let key_status = |name: &str| -> String {
        match std::env::var(name) {
            Ok(p) if !p.is_empty() => {
                let present = std::fs::metadata(&p).is_ok();
                format!(
                    "{}  (file present: {})",
                    p,
                    if present { "yes" } else { "no" }
                )
            }
            _ => "(unset)".to_string(),
        }
    };

    println!("=== Figmig Backend Config ===");
    println!();

    println!("[Database]");
    println!("  DATABASE_URL              {}", read("DATABASE_URL"));
    println!();

    println!("[Cache + Queue]");
    println!("  REDIS_URL                 {}", read("REDIS_URL"));
    println!("  NATS_URL                  {}", read("NATS_URL"));
    println!();

    println!("[S3]");
    println!("  S3_BUCKET_DOCS            {}", read("S3_BUCKET_DOCS"));
    println!("  S3_BUCKET_AVATARS         {}", read("S3_BUCKET_AVATARS"));
    println!("  S3_BUCKET_EXPORTS         {}", read("S3_BUCKET_EXPORTS"));
    println!("  S3_BUCKET_IMPORTS         {}", read("S3_BUCKET_IMPORTS"));
    println!("  S3_BUCKET_ASSETS          {}", read("S3_BUCKET_ASSETS"));
    println!("  AWS_REGION                {}", read("AWS_REGION"));
    println!("  S3_PUBLIC_BASE            {}", read("S3_PUBLIC_BASE"));
    println!();

    println!("[JWT]");
    println!(
        "  JWT_PRIVATE_KEY_PATH      {}",
        key_status("JWT_PRIVATE_KEY_PATH")
    );
    println!(
        "  JWT_PUBLIC_KEY_PATH       {}",
        key_status("JWT_PUBLIC_KEY_PATH")
    );
    println!("  JWT_ISSUER                {}", read("JWT_ISSUER"));
    println!("  JWT_AUDIENCE              {}", read("JWT_AUDIENCE"));
    println!("  JWT_ACCESS_TTL_SEC        {}", read("JWT_ACCESS_TTL_SEC"));
    println!();

    println!("[API]");
    println!("  FIGMA_API_BIND            {}", read("FIGMA_API_BIND"));
    println!(
        "  FIGMA_EXTERNAL_BASE_URL   {}",
        read("FIGMA_EXTERNAL_BASE_URL")
    );
    println!(
        "  CORS_ALLOWED_ORIGINS      {}",
        read("CORS_ALLOWED_ORIGINS")
    );
    println!();

    println!("[Feature flags]");
    println!(
        "  DEV_ALLOW_PLAN_OVERRIDE   {}",
        read("DEV_ALLOW_PLAN_OVERRIDE")
    );
    println!(
        "  DEV_RETURN_RESET_TOKEN    {}",
        read("DEV_RETURN_RESET_TOKEN")
    );
    println!("  EMAIL_PROVIDER            {}", read("EMAIL_PROVIDER"));
    println!();

    println!("[Realtime cleanup intervals]");
    println!(
        "  SNAPSHOT_PRUNE_INTERVAL_SECS    {}",
        read("SNAPSHOT_PRUNE_INTERVAL_SECS")
    );
    println!(
        "  SNAPSHOT_PRUNE_KEEP_PER_PAGE    {}",
        read("SNAPSHOT_PRUNE_KEEP_PER_PAGE")
    );
    println!(
        "  AUDIT_LOG_RETENTION_DAYS        {}",
        read("AUDIT_LOG_RETENTION_DAYS")
    );
    println!(
        "  NOTIFICATIONS_READ_RETENTION_DAYS  {}",
        read("NOTIFICATIONS_READ_RETENTION_DAYS")
    );
    println!(
        "  WS_HEARTBEAT_INTERVAL_SECS      {}",
        read("WS_HEARTBEAT_INTERVAL_SECS")
    );
    println!(
        "  WS_PONG_TIMEOUT_SECS            {}",
        read("WS_PONG_TIMEOUT_SECS")
    );
}

/// Redact secrets from a single env-var value before printing.
///
/// Two strategies:
///   1. **DSN URL** — if the value matches one of our known schemes
///      (`postgres://`, `postgresql://`, `redis://`, `rediss://`,
///      `amqp://`, `amqps://`, `nats://`, `mongodb://`) and contains
///      a `user:password@host` segment in the authority, the password
///      portion is replaced with `****`. URLs with no `@` or no `:`
///      in the userinfo are returned unchanged.
///   2. **Keyword-style** — for anything containing the literal
///      `password=` or `secret=`, replace the token immediately after
///      the `=` (up to the next whitespace, `&`, `;`, or end-of-string)
///      with `****`. Covers Postgres keyword DSNs and miscellaneous
///      `KEY=value secret=value` strings.
///
/// Bare strings without either marker are returned verbatim — we
/// don't want to redact non-secret values like `JWT_ISSUER=figma-api`.
fn redact_secret(value: &str) -> String {
    // --- 1. DSN URL redaction ------------------------------------------
    // Match scheme://userinfo@host... and replace the password half
    // of the userinfo with `****`. We treat each known scheme prefix
    // explicitly so we don't accidentally rewrite arbitrary text that
    // happens to contain `://`.
    const URL_SCHEMES: &[&str] = &[
        "postgres://",
        "postgresql://",
        "redis://",
        "rediss://",
        "amqp://",
        "amqps://",
        "nats://",
        "mongodb://",
    ];
    for scheme in URL_SCHEMES {
        if let Some(rest) = value.strip_prefix(scheme) {
            // Split off everything before the first `/` or `?` so we
            // only mutate the authority. Anything after stays as-is.
            let (authority, tail) = match rest.find(|c: char| c == '/' || c == '?') {
                Some(idx) => (&rest[..idx], &rest[idx..]),
                None => (rest, ""),
            };
            // The userinfo is the part before the rightmost `@` in the
            // authority. Rightmost so passwords containing `@` (rare
            // but legal when percent-encoded) don't cause us to split
            // in the wrong place.
            let Some(at_idx) = authority.rfind('@') else {
                // No userinfo → no password to redact. Leave alone.
                return value.to_string();
            };
            let (userinfo, host) = (&authority[..at_idx], &authority[at_idx..]);
            // Userinfo without a `:` is just a username; nothing to
            // redact. Otherwise replace everything after the first
            // `:` with `****`.
            let Some(colon_idx) = userinfo.find(':') else {
                return value.to_string();
            };
            let user = &userinfo[..colon_idx];
            return format!("{scheme}{user}:****{host}{tail}");
        }
    }

    // --- 2. password= / secret= keyword redaction ----------------------
    // Look for either marker, then replace the run-on token after `=`
    // until the next whitespace / `&` / `;` / end of string. We apply
    // the same logic to both keywords by looping over the markers.
    let mut out = value.to_string();
    for marker in ["password=", "secret="] {
        loop {
            // Case-insensitive prefix search: the env var might use
            // `Password=` or `SECRET=` in keyword DSNs.
            let lower = out.to_ascii_lowercase();
            let Some(start) = lower.find(marker) else {
                break;
            };
            let value_start = start + marker.len();
            let end = out[value_start..]
                .find(|c: char| c.is_whitespace() || c == '&' || c == ';')
                .map(|i| value_start + i)
                .unwrap_or(out.len());
            // Skip rewriting if it's already `****` to keep the
            // function idempotent.
            if &out[value_start..end] == "****" {
                // Bump past this marker so the loop doesn't spin.
                // Easiest way: chop the prefix up-to-and-including
                // this marker and recurse on the suffix.
                let prefix = out[..end].to_string();
                let suffix_redacted = redact_secret(&out[end..]);
                return format!("{prefix}{suffix_redacted}");
            }
            out.replace_range(value_start..end, "****");
        }
    }
    out
}

/// Schema version of the JSON document produced by `backup-dump`.
/// Bump on any breaking shape change (renamed/removed fields, type
/// changes) so consumers can decide whether they understand the
/// payload before parsing it.
const BACKUP_DUMP_SCHEMA_VERSION: u32 = 1;

/// `figma-cli backup-dump` — serialize an entire workspace's data to
/// JSON. One SQL query per section; everything lives in Postgres so
/// this is a read-only pull — no S3 / Redis / NATS round-trips. The
/// output is intended for ops + migration scripts that need a
/// dependency-free snapshot of a tenant.
///
/// Sections:
///   * `workspace`  — the full workspaces row (via `row_to_json`) so
///     newly-added columns appear in the dump without code changes.
///   * `members`    — workspace_members joined with users so display
///     name + email come along for the ride.
///   * `projects`   — id / name / archived_at / created_at.
///   * `documents`  — metadata + tags array + snapshot_count +
///     storage_bytes (rolled up from document_snapshots.byte_len).
///   * `audit_tail` — most-recent 200 workspace_audit_log rows for
///     the workspace, in created_at DESC order, full row via
///     `row_to_json`.
///
/// Missing workspace → print "Workspace not found." and exit 1.
async fn backup_dump(workspace_id: Uuid, out: Option<PathBuf>) -> anyhow::Result<()> {
    let cfg = PgConfig::from_env().context("load PgConfig")?;
    let pool = pg::connect(&cfg).await?;

    // --- Workspace row (also drives the "not found" exit) ----------------
    // `row_to_json(w)` gives us the entire row as a single jsonb-shaped
    // Value, so the dump format does not have to track every ALTER TABLE
    // that adds a column (logo_url, organization_id, …).
    let workspace_row = sqlx::query!(
        r#"
        SELECT row_to_json(w) AS "row!: serde_json::Value"
        FROM workspaces w
        WHERE w.id = $1
        "#,
        workspace_id
    )
    .fetch_optional(&pool)
    .await
    .context("select workspace row")?;

    let Some(workspace_row) = workspace_row else {
        // Mirrors the `figma-cli health` convention: write the
        // operator-facing message to stderr is not necessary here — the
        // task spec asks for stdout + exit 1, so we keep it on stdout.
        println!("Workspace not found.");
        std::process::exit(1);
    };

    // --- Members ---------------------------------------------------------
    // Members carry their human-readable display_name + email so the
    // dump is self-describing; without them a migration consumer would
    // need a parallel users export to render anything meaningful.
    let member_rows = sqlx::query!(
        r#"
        SELECT m.user_id     AS "user_id!: Uuid",
               u.display_name AS "display_name!: String",
               u.email::text  AS "email!: String",
               m.role         AS "role!: String",
               to_char(m.added_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                              AS "added_at!: String"
        FROM workspace_members m
        JOIN users u ON u.id = m.user_id
        WHERE m.workspace_id = $1
        ORDER BY m.added_at ASC
        "#,
        workspace_id
    )
    .fetch_all(&pool)
    .await
    .context("select workspace members")?;

    let members: Vec<serde_json::Value> = member_rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "user_id": r.user_id,
                "display_name": r.display_name,
                "email": r.email,
                "role": r.role,
                "added_at": r.added_at,
            })
        })
        .collect();

    // --- Projects --------------------------------------------------------
    // We intentionally include deleted projects too (no
    // `deleted_at IS NULL` filter) — a backup should be lossless. The
    // schema column `deleted_at` is not in the spec-mandated output
    // shape, so we omit it from each row to match the documented
    // contract; only `archived_at` ships out.
    let project_rows = sqlx::query!(
        r#"
        SELECT id           AS "id!: Uuid",
               name         AS "name!: String",
               to_char(archived_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                            AS "archived_at?: String",
               to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                            AS "created_at!: String"
        FROM projects
        WHERE workspace_id = $1
        ORDER BY created_at ASC
        "#,
        workspace_id
    )
    .fetch_all(&pool)
    .await
    .context("select workspace projects")?;

    let projects: Vec<serde_json::Value> = project_rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.id,
                "name": r.name,
                "archived_at": r.archived_at,
                "created_at": r.created_at,
            })
        })
        .collect();

    // --- Documents ------------------------------------------------------
    // Snapshot count + storage_bytes are rolled up via lateral
    // subqueries so we can keep the documents projection a single
    // query (no extra round-trips per document). Tags come in as a
    // text[] from the COALESCE(ARRAY(...), ARRAY[]::text[]) pattern
    // so the field is always an array, never null.
    let document_rows = sqlx::query!(
        r#"
        SELECT
            d.id              AS "id!: Uuid",
            d.name            AS "name!: String",
            d.owner_user_id   AS "owner_user_id!: Uuid",
            d.project_id      AS "project_id?: Uuid",
            d.kind            AS "kind!: String",
            to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                              AS "created_at!: String",
            to_char(d.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                              AS "updated_at!: String",
            to_char(d.deleted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                              AS "deleted_at?: String",
            COALESCE(
                ARRAY(SELECT tag FROM document_tags
                      WHERE document_id = d.id
                      ORDER BY tag),
                ARRAY[]::text[]
            )                 AS "tags!: Vec<String>",
            (SELECT COUNT(*)::BIGINT FROM document_snapshots
             WHERE document_id = d.id)
                              AS "snapshot_count!: i64",
            (SELECT COALESCE(SUM(byte_len), 0)::BIGINT FROM document_snapshots
             WHERE document_id = d.id)
                              AS "storage_bytes!: i64"
        FROM documents d
        WHERE d.workspace_id = $1
        ORDER BY d.created_at ASC
        "#,
        workspace_id
    )
    .fetch_all(&pool)
    .await
    .context("select workspace documents")?;

    let documents: Vec<serde_json::Value> = document_rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.id,
                "name": r.name,
                "owner_user_id": r.owner_user_id,
                "project_id": r.project_id,
                "kind": r.kind,
                "created_at": r.created_at,
                "updated_at": r.updated_at,
                "deleted_at": r.deleted_at,
                "tags": r.tags,
                "snapshot_count": r.snapshot_count,
                "storage_bytes": r.storage_bytes,
            })
        })
        .collect();

    // --- Audit tail (last 200 rows) -------------------------------------
    // `row_to_json` again so the dump survives column additions to
    // workspace_audit_log without a code change. created_at lands as a
    // JSON timestamp string courtesy of PG's default.
    let audit_rows = sqlx::query!(
        r#"
        SELECT row_to_json(a) AS "row!: serde_json::Value"
        FROM workspace_audit_log a
        WHERE a.workspace_id = $1
        ORDER BY a.created_at DESC
        LIMIT 200
        "#,
        workspace_id
    )
    .fetch_all(&pool)
    .await
    .context("select workspace audit tail")?;

    let audit_tail: Vec<serde_json::Value> = audit_rows.into_iter().map(|r| r.row).collect();

    // --- dumped_at + default --out filename ------------------------------
    // We ask PG for both the full ISO timestamp and the bare date so
    // we don't have to pull chrono into this crate just for the
    // default-filename suffix. The existing `to_char` style used
    // elsewhere in this file is the same.
    let now_strs = sqlx::query!(
        r#"
        SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                                                       AS "iso!: String",
               to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD')
                                                       AS "date!: String"
        "#
    )
    .fetch_one(&pool)
    .await
    .context("select now() timestamp for dump header")?;

    // First 8 hex chars of the workspace id — same short form used by
    // `audit-tail` so a dump file and its audit row line up by eye.
    let short_id = {
        let s = workspace_id.to_string();
        s.chars().take(8).collect::<String>()
    };

    let out_path =
        out.unwrap_or_else(|| PathBuf::from(format!("backup-{}-{}.json", short_id, now_strs.date)));

    // --- Compose the final JSON ----------------------------------------
    let payload = serde_json::json!({
        "schema_version": BACKUP_DUMP_SCHEMA_VERSION,
        "dumped_at": now_strs.iso,
        "workspace": workspace_row.row,
        "members": members,
        "projects": projects,
        "documents": documents,
        "audit_tail": audit_tail,
    });

    // --- Write file + summary line -------------------------------------
    // `to_writer_pretty` keeps the file diff-friendly for ops; the
    // summary line lands on stdout so callers can pipe it.
    let file = std::fs::File::create(&out_path)
        .with_context(|| format!("create {}", out_path.display()))?;
    serde_json::to_writer_pretty(&file, &payload)
        .with_context(|| format!("write json to {}", out_path.display()))?;
    // Make sure the trailing newline is on disk before we declare
    // success (pretty-printer omits it).
    use std::io::Write as _;
    {
        let mut file = file;
        file.write_all(b"\n").ok();
        file.flush().ok();
    }

    println!(
        "Dumped workspace {} to {}: {} members, {} projects, {} docs, {} audit entries",
        workspace_id,
        out_path.display(),
        members.len(),
        projects.len(),
        documents.len(),
        audit_tail.len(),
    );

    Ok(())
}

/// `figma-cli validate-backup` — read a `backup-dump` JSON file and
/// verify structural correctness without touching the database. This
/// is the inverse of `backup_dump`: every shape decision encoded in
/// the producer is asserted here.
///
/// Validation phases (each layered on top of the last so we don't
/// keep cascading errors after a structural problem):
///   1. JSON parses (else: hard exit 1).
///   2. `schema_version` present and == `BACKUP_DUMP_SCHEMA_VERSION`.
///   3. Required top-level sections are present.
///   4. Per-section row shape: each row has the fields the producer
///      promised (id / name / role / etc.). Type checks are minimal
///      — we look for presence and string/uuid shape, not deep
///      validation of column-level constraints.
///   5. Cross-references between sections (documents → projects,
///      documents → members, audit_tail → members). Missing audit
///      actors are *warnings* (the actor may have been removed since
///      the row was written); the other two are hard errors.
///
/// Exit code is 0 iff `errors == 0`. Warnings never fail.
fn validate_backup(file: &PathBuf) -> anyhow::Result<()> {
    // --- 1. Read + parse JSON -------------------------------------------
    // We bubble file-IO errors via `?` (anyhow renders them inline);
    // JSON parse failures get the spec-mandated "Invalid JSON: ..."
    // line + exit 1.
    let raw = std::fs::read_to_string(file).with_context(|| format!("read {}", file.display()))?;
    let root: serde_json::Value = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(e) => {
            println!("Invalid JSON: {e}");
            std::process::exit(1);
        }
    };

    // Accumulate errors + warnings; print them at the end alongside
    // the summary so the operator sees a single coherent report.
    let mut errors: Vec<String> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    // --- 2. schema_version ----------------------------------------------
    // The producer hard-codes `BACKUP_DUMP_SCHEMA_VERSION` (currently
    // 1). Anything else means the consumer (this validator) and the
    // file disagree on shape, which is a hard fail.
    let schema_version = root.get("schema_version").and_then(|v| v.as_u64());
    let schema_ok = match schema_version {
        Some(v) if v as u32 == BACKUP_DUMP_SCHEMA_VERSION => true,
        Some(v) => {
            errors.push(format!(
                "schema_version mismatch: expected {}, got {}",
                BACKUP_DUMP_SCHEMA_VERSION, v
            ));
            false
        }
        None => {
            errors.push("missing top-level field: schema_version".to_string());
            false
        }
    };

    // If schema_version is wrong/missing we still continue so the
    // operator gets the full picture rather than a one-line bail-out;
    // the exit-1 still fires at the bottom because `errors` is
    // non-empty.

    // --- 3. Required top-level fields -----------------------------------
    let required_top = [
        "workspace",
        "members",
        "projects",
        "documents",
        "audit_tail",
    ];
    for field in required_top {
        if root.get(field).is_none() {
            errors.push(format!("missing top-level field: {field}"));
        }
    }

    // Pull each section out as an Option so the rest of the function
    // can treat "missing" and "present-but-wrong-type" uniformly.
    let workspace = root.get("workspace");
    let members = root.get("members").and_then(|v| v.as_array());
    let projects = root.get("projects").and_then(|v| v.as_array());
    let documents = root.get("documents").and_then(|v| v.as_array());
    let audit_tail = root.get("audit_tail").and_then(|v| v.as_array());

    // Type-shape errors for the array-shaped sections. We only add
    // these when the field is *present* but not an array — the
    // "missing" case is already covered by the required-fields loop
    // above.
    for (name, present, is_array) in [
        ("members", root.get("members").is_some(), members.is_some()),
        (
            "projects",
            root.get("projects").is_some(),
            projects.is_some(),
        ),
        (
            "documents",
            root.get("documents").is_some(),
            documents.is_some(),
        ),
        (
            "audit_tail",
            root.get("audit_tail").is_some(),
            audit_tail.is_some(),
        ),
    ] {
        if present && !is_array {
            errors.push(format!("{name}: expected an array"));
        }
    }

    // --- 4a. workspace row shape ----------------------------------------
    // `backup_dump` emits the workspace via `row_to_json`, so the row
    // is an object with at least these fields. We only assert the
    // four called out by the task spec; new columns are fine.
    let mut workspace_name: Option<String> = None;
    if let Some(ws) = workspace {
        if !ws.is_object() {
            errors.push("workspace: expected an object".to_string());
        } else {
            for field in ["id", "name", "plan", "created_at"] {
                if ws.get(field).is_none() {
                    errors.push(format!("workspace: missing field {field}"));
                }
            }
            workspace_name = ws
                .get("name")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
        }
    }

    // --- 4b. members[] row shape + collect user_id set -----------------
    // The user_id set is consumed by the cross-reference pass below.
    // We accept either a UUID string or any non-null JSON scalar so
    // the validator doesn't false-flag a producer that switched the
    // serialization (e.g. to a tagged enum) — presence is what
    // matters at this layer.
    let mut member_user_ids: std::collections::HashSet<String> = std::collections::HashSet::new();
    if let Some(arr) = members {
        for (i, row) in arr.iter().enumerate() {
            if !row.is_object() {
                errors.push(format!("members[{i}]: expected an object"));
                continue;
            }
            for field in ["user_id", "email", "role"] {
                if row.get(field).is_none() {
                    errors.push(format!("members[{i}]: missing field {field}"));
                }
            }
            if let Some(uid) = row.get("user_id").and_then(|v| v.as_str()) {
                member_user_ids.insert(uid.to_string());
            }
        }
    }

    // --- 4c. projects[] row shape + collect id set ----------------------
    let mut project_ids: std::collections::HashSet<String> = std::collections::HashSet::new();
    if let Some(arr) = projects {
        for (i, row) in arr.iter().enumerate() {
            if !row.is_object() {
                errors.push(format!("projects[{i}]: expected an object"));
                continue;
            }
            for field in ["id", "name", "created_at"] {
                if row.get(field).is_none() {
                    errors.push(format!("projects[{i}]: missing field {field}"));
                }
            }
            if let Some(id) = row.get("id").and_then(|v| v.as_str()) {
                project_ids.insert(id.to_string());
            }
        }
    }

    // --- 4d. documents[] row shape + cross-reference checks ------------
    // `project_id` is allowed to be null (drafts). We only check
    // cross-references when the field is present and non-null.
    if let Some(arr) = documents {
        for (i, row) in arr.iter().enumerate() {
            if !row.is_object() {
                errors.push(format!("documents[{i}]: expected an object"));
                continue;
            }
            for field in ["id", "name", "owner_user_id", "created_at"] {
                if row.get(field).is_none() {
                    errors.push(format!("documents[{i}]: missing field {field}"));
                }
            }
            // `project_id` must be present (key exists) but may be
            // JSON null. Treat a wholly-missing key as a hard error
            // so we don't silently accept a malformed dump.
            if row.get("project_id").is_none() {
                errors.push(format!("documents[{i}]: missing field project_id"));
            }

            // Cross-ref: project_id (when non-null) must be in projects[].id.
            if let Some(pid_val) = row.get("project_id") {
                if !pid_val.is_null() {
                    if let Some(pid) = pid_val.as_str() {
                        if !project_ids.contains(pid) {
                            errors.push(format!(
                                "documents[{i}]: project_id {pid} not present in projects[]"
                            ));
                        }
                    } else {
                        errors.push(format!(
                            "documents[{i}]: project_id has unexpected JSON type"
                        ));
                    }
                }
            }

            // Cross-ref: owner_user_id must be in members[].user_id.
            if let Some(oid) = row.get("owner_user_id").and_then(|v| v.as_str()) {
                if !member_user_ids.contains(oid) {
                    errors.push(format!(
                        "documents[{i}]: owner_user_id {oid} not present in members[]"
                    ));
                }
            }
        }
    }

    // --- 4e. audit_tail[] cross-reference (warnings, not errors) -------
    // The spec is explicit: a missing actor is a warning, because an
    // actor row may have been removed (user deleted) between when the
    // audit row was written and when the dump was taken.
    if let Some(arr) = audit_tail {
        for (i, row) in arr.iter().enumerate() {
            // Each row is `row_to_json(workspace_audit_log)` — we
            // don't deep-check its shape, only the actor cross-ref.
            if !row.is_object() {
                errors.push(format!("audit_tail[{i}]: expected an object"));
                continue;
            }
            if let Some(actor_val) = row.get("actor_user_id") {
                if !actor_val.is_null() {
                    if let Some(actor_id) = actor_val.as_str() {
                        if !member_user_ids.contains(actor_id) {
                            warnings.push(format!(
                                "audit_tail[{i}]: actor_user_id {actor_id} not present in members[] \
                                 (actor may have been removed)"
                            ));
                        }
                    }
                    // Non-string, non-null actor_id: not worth a
                    // warning AND not worth a hard error — the audit
                    // row blob is opaque by design.
                }
            }
        }
    }

    // --- 5. Print errors + warnings + summary --------------------------
    // Print each detail line first (operators want the *what* before
    // the rollup), then the spec-mandated summary block.
    for e in &errors {
        println!("error: {e}");
    }
    for w in &warnings {
        println!("warning: {w}");
    }

    // Build the summary. We always print every line so an empty
    // section still reads as "members: 0" rather than disappearing.
    let schema_str = match schema_version {
        Some(v) if schema_ok => format!("schema_version={v}"),
        Some(v) => format!("schema_version={v} (UNSUPPORTED)"),
        None => "schema_version=?".to_string(),
    };

    // Workspace name falls back to "(unknown)" when the field is
    // missing — the summary stays the same shape across success and
    // partial-failure runs.
    let ws_label = workspace_name.unwrap_or_else(|| "(unknown)".to_string());

    let prefix = if errors.is_empty() {
        // U+2713 CHECK MARK — same glyph used by the rest of this CLI.
        "\u{2713}"
    } else {
        // U+2717 BALLOT X for failure rollup so callers can grep.
        "\u{2717}"
    };
    println!("{prefix} Validated {} ({schema_str})", file.display());
    println!("  workspace: {ws_label}");
    println!("  members: {}", members.map(|a| a.len()).unwrap_or(0));
    println!("  projects: {}", projects.map(|a| a.len()).unwrap_or(0));
    println!("  documents: {}", documents.map(|a| a.len()).unwrap_or(0));
    println!("  audit_tail: {}", audit_tail.map(|a| a.len()).unwrap_or(0));
    println!("  warnings: {}", warnings.len());
    println!("  errors: {}", errors.len());

    // Exit 1 if any hard error fired. Warnings never fail.
    if !errors.is_empty() {
        std::process::exit(1);
    }
    Ok(())
}

/// `figma-cli purge` — permanently delete documents that have been in
/// the trash (`deleted_at IS NOT NULL`) for at least `--older-than`
/// days. Soft-deleted documents accumulate forever until something
/// like this runs.
///
/// Flow:
///   1. SELECT eligible rows (ORDER BY deleted_at ASC).
///   2. Print preview (count + first 10).
///   3. If `--dry-run`, stop here.
///   4. Otherwise prompt for `y` confirmation, then
///      `DELETE FROM documents WHERE id = ANY($1)` in one statement.
///      FK ON DELETE CASCADE on snapshots / ACLs / comments / etc.
///      cleans up the downstream rows.
async fn purge_trashed_documents(older_than: i64, dry_run: bool) -> anyhow::Result<()> {
    if older_than <= 0 {
        return Err(anyhow!("--older-than must be > 0"));
    }

    let cfg = PgConfig::from_env().context("load PgConfig")?;
    let pool = pg::connect(&cfg).await?;

    // Same `($1 || ' days')::interval` trick used by
    // `figma_realtime::snapshot_pruner` — keeps `older_than` a single
    // parameterised bind without re-planning per call. We cast
    // `deleted_at` to text inside the query so this crate doesn't have
    // to pull a chrono / time dependency just to format the timestamp
    // for the preview table.
    let rows = sqlx::query!(
        r#"
        SELECT id           AS "id!: Uuid",
               workspace_id AS "workspace_id!: Uuid",
               name         AS "name!: String",
               to_char(deleted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                            AS "deleted_at!: String"
        FROM documents
        WHERE deleted_at IS NOT NULL
          AND deleted_at < now() - ($1 || ' days')::interval
        ORDER BY deleted_at ASC
        "#,
        older_than.to_string()
    )
    .fetch_all(&pool)
    .await
    .context("select trashed documents")?;

    let total = rows.len();
    println!("Found {total} trashed documents older than {older_than} days.");

    // List up to the first 10 with id / workspace_id / name / deleted_at
    // so the operator can sanity-check the preview before confirming.
    for r in rows.iter().take(10) {
        println!(
            "  {}  ws={}  name={:?}  deleted_at={}",
            r.id, r.workspace_id, r.name, r.deleted_at
        );
    }
    if total > 10 {
        println!("  \u{2026} (+{} more)", total - 10);
    }

    if total == 0 {
        // Nothing to do — exit 0 cleanly whether or not --dry-run was set.
        return Ok(());
    }

    if dry_run {
        println!("(dry-run: no deletions)");
        return Ok(());
    }

    // Prompt for confirmation. This is destructive (FK cascades will
    // remove snapshots, ACLs, comments, stars, share tokens, etc.), so
    // we require an explicit `y` on stdin rather than silently nuking
    // rows just because the operator typo'd the command.
    print!(
        "Permanently delete {total} document(s)? FK cascades will \
         remove snapshots/comments/ACLs/etc. Type 'y' to confirm: "
    );
    use std::io::Write;
    std::io::stdout().flush().ok();
    let mut answer = String::new();
    std::io::stdin()
        .read_line(&mut answer)
        .context("read confirmation from stdin")?;
    let answer = answer.trim();
    if !answer.eq_ignore_ascii_case("y") && !answer.eq_ignore_ascii_case("yes") {
        println!("aborted (no rows deleted)");
        return Ok(());
    }

    // One DELETE with id = ANY($1). The `documents` table has FK
    // cascades on every dependent table (snapshots, ACLs, comments,
    // stars, share_tokens, …) so this is a single round-trip even for
    // large trash sweeps. No per-batch limit is applied — the size of
    // the trash bucket is bounded by real-world workspace churn, and
    // splitting the delete would only matter if we started seeing
    // multi-million-row sweeps, which would also indicate that this
    // job hasn't been running often enough.
    let ids: Vec<Uuid> = rows.iter().map(|r| r.id).collect();
    let deleted = sqlx::query!(r#"DELETE FROM documents WHERE id = ANY($1)"#, &ids)
        .execute(&pool)
        .await
        .context("delete trashed documents")?;
    println!("Purged {} documents.", deleted.rows_affected());

    Ok(())
}

/// `figma-cli health` — fetch `/healthz/deep` from a running figma-api
/// instance and pretty-print per-dependency rows. Exits 0/1/2/3 based on
/// the response status so this can be wired into a runbook or CI smoke
/// check.
async fn health(base_url: String) -> anyhow::Result<()> {
    // Trim a trailing slash so `--url http://host/` and `--url http://host`
    // both resolve to the same `/healthz/deep` URL.
    let trimmed = base_url.trim_end_matches('/');
    let url = format!("{trimmed}/healthz/deep");

    // Short timeout — this command is meant to be run interactively. If
    // the server can't answer in 5s we'd rather fail fast and surface a
    // clear "is the API running?" signal than hang.
    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            eprintln!("error: build http client: {e}");
            std::process::exit(3);
        }
    };

    let resp = match client.get(&url).send().await {
        Ok(r) => r,
        Err(e) => {
            eprintln!("error: GET {url}: {e}");
            std::process::exit(3);
        }
    };

    let http_status = resp.status();
    // We keep parsing on non-2xx because /healthz/deep returns 503 with
    // a structured body when PG is down — the table is still useful to
    // print. But we *also* remember that the HTTP was non-2xx so the
    // exit code roll-up downgrades to "fail" (2) even if the body's
    // self-reported `status` somehow disagrees.
    let http_ok = http_status.is_success();

    let body: serde_json::Value = match resp.json().await {
        Ok(v) => v,
        Err(e) => {
            eprintln!("error: parse JSON from {url}: {e}");
            // If the body wasn't JSON the server is misbehaving — treat
            // as fail rather than network-error so the operator sees
            // exit 2 and inspects the API logs.
            std::process::exit(2);
        }
    };

    let status_label = body
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("unknown")
        .to_string();
    let uptime_seconds = body
        .get("uptime_seconds")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);

    println!(
        "Status: {} (uptime: {})",
        status_label,
        format_uptime(uptime_seconds)
    );

    if let Some(deps) = body.get("dependencies").and_then(|v| v.as_array()) {
        for dep in deps {
            let name = dep
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("?")
                .to_string();
            let status = dep
                .get("status")
                .and_then(|v| v.as_str())
                .unwrap_or("?")
                .to_string();
            let latency_ms = dep.get("latency_ms").and_then(|v| v.as_i64());
            let note = dep
                .get("note")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty());

            // Map per-dep `status` → glyph + label + latency rendering.
            //   ok       → "\u{2713}" + "OK"     + "{}ms"
            //   skipped  → "\u{23ED}" + "SKIPPED"+ "" (latency is None)
            //   fail/?   → "\u{2717}" + status uppercased + latency if present
            let (glyph, label) = match status.as_str() {
                "ok" => ("\u{2713}", "OK".to_string()),
                "skipped" => ("\u{23ED}", "SKIPPED".to_string()),
                other => ("\u{2717}", other.to_uppercase()),
            };
            let latency_col = match (status.as_str(), latency_ms) {
                ("skipped", _) | (_, None) => String::new(),
                (_, Some(ms)) => format!("{ms}ms"),
            };

            // Column widths chosen so a typical row lands at < 60 cols
            // even with long dep names like "postgres".
            let mut line = format!("{glyph} {name:<15} {label:<7} {latency_col}");
            if let Some(n) = note {
                // Trim trailing whitespace before appending the note so
                // we don't end up with "OK     5ms   (note)" gaps.
                let trimmed = line.trim_end().to_string();
                line = format!("{trimmed}  ({n})");
            }
            println!("{line}");
        }
    }

    // Roll up exit code. HTTP non-2xx always wins over `status: "ok"` in
    // the body — if the server returned 503 we exit 2 even if it lies
    // about the body status (shouldn't happen, but defensive).
    if !http_ok {
        std::process::exit(2);
    }
    match status_label.as_str() {
        "ok" => Ok(()),
        "degraded" => std::process::exit(1),
        "fail" => std::process::exit(2),
        // Unknown status word → treat as fail so operators notice.
        _ => std::process::exit(2),
    }
}

/// Render an uptime in seconds as `Hh Mm` (e.g. `3h 12m`) for the
/// `Status: …` header line. Falls back to `Nm` for sub-hour values
/// and `Ns` for sub-minute values so we don't print `0h 0m` for a
/// freshly-started process.
fn format_uptime(seconds: i64) -> String {
    if seconds < 0 {
        return format!("{seconds}s");
    }
    let h = seconds / 3600;
    let m = (seconds % 3600) / 60;
    let s = seconds % 60;
    if h > 0 {
        format!("{h}h {m}m")
    } else if m > 0 {
        format!("{m}m")
    } else {
        format!("{s}s")
    }
}

/// Truncate `s` to at most `max` characters, appending an ellipsis when
/// truncation actually occurred. Operates on chars, not bytes, so multi-byte
/// names render cleanly in the terminal.
fn trunc(s: &str, max: usize) -> String {
    let len = s.chars().count();
    if len <= max {
        return s.to_owned();
    }
    if max == 0 {
        return String::new();
    }
    // Reserve one column for the ellipsis character.
    let take = max.saturating_sub(1);
    let mut out: String = s.chars().take(take).collect();
    out.push('\u{2026}');
    out
}

async fn audit_tail(
    workspace_id: Option<Uuid>,
    limit: i64,
    action: Option<String>,
) -> anyhow::Result<()> {
    if limit <= 0 {
        return Err(anyhow!("--limit must be > 0"));
    }

    let cfg = PgConfig::from_env().context("load PgConfig")?;
    let pool = pg::connect(&cfg).await?;

    // We use `query_as` (not the macro) so the optional filter binds stay
    // simple — `$1::uuid IS NULL OR …` pattern from the task spec.
    let rows: Vec<(
        Uuid,           // workspace_id
        Option<String>, // workspace_name
        String,         // action
        String,         // target_type
        Option<Uuid>,   // target_id
        Option<Uuid>,   // actor_user_id
        Option<String>, // actor_name
        Option<String>, // note
        String,         // created_at (TEXT)
    )> = sqlx::query_as(
        r#"
        SELECT a.workspace_id,
               w.name AS workspace_name,
               a.action,
               a.target_type,
               a.target_id,
               a.actor_user_id,
               u.display_name AS actor_name,
               a.note,
               to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at
        FROM workspace_audit_log a
        LEFT JOIN workspaces w ON w.id = a.workspace_id
        LEFT JOIN users u ON u.id = a.actor_user_id
        WHERE ($1::uuid IS NULL OR a.workspace_id = $1)
          AND ($2::text IS NULL OR a.action = $2)
        ORDER BY a.created_at DESC
        LIMIT $3
        "#,
    )
    .bind(workspace_id)
    .bind(action.as_deref())
    .bind(limit)
    .fetch_all(&pool)
    .await
    .context("query workspace_audit_log")?;

    if rows.is_empty() {
        println!("(no rows)");
        return Ok(());
    }

    // Column widths chosen to fit a standard 120-col terminal.
    const W_TIME: usize = 21; // "2026-05-23T01:42:11Z " (20 + pad)
    const W_WS: usize = 18;
    const W_ACTOR: usize = 18;
    const W_ACTION: usize = 24;
    const W_TARGET: usize = 22;
    // NOTE has no fixed width — runs to end of line and gets truncated.
    const W_NOTE: usize = 40;

    println!(
        "{:<w_time$}{:<w_ws$}{:<w_actor$}{:<w_action$}{:<w_target$}{}",
        "TIME (UTC)",
        "WORKSPACE",
        "ACTOR",
        "ACTION",
        "TARGET",
        "NOTE",
        w_time = W_TIME,
        w_ws = W_WS,
        w_actor = W_ACTOR,
        w_action = W_ACTION,
        w_target = W_TARGET,
    );

    for (ws_id, ws_name, action, target_type, target_id, _actor_id, actor_name, note, created_at) in
        rows
    {
        // Workspace: prefer name; fall back to short id.
        let ws_label = match ws_name {
            Some(n) if !n.is_empty() => trunc(&n, W_WS - 1),
            _ => trunc(&short_uuid(&ws_id), W_WS - 1),
        };
        let actor_label = match actor_name {
            Some(n) if !n.is_empty() => trunc(&n, W_ACTOR - 1),
            _ => "\u{2014}".to_string(),
        };
        // Target column: `{target_type}:{short_uuid}` when both present,
        // otherwise just whichever side is filled.
        let target_label = match target_id {
            Some(id) => trunc(
                &format!("{}:{}", target_type, short_uuid(&id)),
                W_TARGET - 1,
            ),
            None => trunc(&target_type, W_TARGET - 1),
        };
        let note_label = match note {
            Some(n) if !n.is_empty() => trunc(&n, W_NOTE),
            _ => "\u{2014}".to_string(),
        };

        println!(
            "{:<w_time$}{:<w_ws$}{:<w_actor$}{:<w_action$}{:<w_target$}{}",
            created_at,
            ws_label,
            actor_label,
            trunc(&action, W_ACTION - 1),
            target_label,
            note_label,
            w_time = W_TIME,
            w_ws = W_WS,
            w_actor = W_ACTOR,
            w_action = W_ACTION,
            w_target = W_TARGET,
        );
    }

    Ok(())
}

/// First 8 hex chars of a UUID — enough to be unambiguous in a short table.
fn short_uuid(id: &Uuid) -> String {
    let s = id.to_string();
    s.chars().take(8).chain("\u{2026}".chars()).collect()
}

async fn migrate() -> anyhow::Result<()> {
    let cfg = PgConfig::from_env().context("load PgConfig")?;
    let pool = pg::connect(&cfg).await?;
    tracing::info!("running migrations");
    sqlx::migrate!("../../migrations")
        .run(&pool)
        .await
        .context("apply migrations")?;
    println!("migrations applied");
    Ok(())
}

async fn create_user(
    email: String,
    display_name: String,
    avatar_url: Option<String>,
    password: Option<String>,
    password_stdin: bool,
) -> anyhow::Result<()> {
    let email = email.trim().to_owned();
    if email.is_empty() || !email.contains('@') {
        return Err(anyhow!("--email must look like an email address"));
    }
    if display_name.trim().is_empty() {
        return Err(anyhow!("--display-name must not be empty"));
    }
    let password = match (password, password_stdin) {
        (Some(password), false) => password,
        (None, true) => {
            let mut password = String::new();
            io::stdin()
                .read_line(&mut password)
                .context("read password from stdin")?;
            if password.ends_with('\n') {
                password.pop();
                if password.ends_with('\r') {
                    password.pop();
                }
            }
            password
        }
        (None, false) => {
            rpassword::prompt_password("password: ").context("read password from terminal")?
        }
        (Some(_), true) => unreachable!("clap rejects conflicting password inputs"),
    };
    if password.len() < 8 {
        return Err(anyhow!("password must be at least 8 characters"));
    }

    let hasher = Argon2idHasher::default();
    let hash = hasher.hash(&password).context("hash password")?;

    let cfg = PgConfig::from_env().context("load PgConfig")?;
    let pool = pg::connect(&cfg).await?;

    let id = Uuid::now_v7();
    sqlx::query(
        r#"
        INSERT INTO users (
            id, email, password_hash, display_name, avatar_url, email_verified_at
        )
        VALUES ($1, $2::citext, $3, $4, $5, now())
        "#,
    )
    .bind(id)
    .bind(&email)
    .bind(hash.as_bytes())
    .bind(&display_name)
    .bind(&avatar_url)
    .execute(&pool)
    .await
    .context("insert user")?;

    println!("created user {id} <{email}>");
    Ok(())
}

fn hash_secret(label: &str, min_length: usize) -> anyhow::Result<()> {
    let minimum = min_length.max(1);
    let prompt = format!("{label}: ");
    let confirm_prompt = format!("confirm {label}: ");
    let secret = rpassword::prompt_password(&prompt).context("read secret from stdin")?;
    if secret.chars().count() < minimum {
        return Err(anyhow!("{label} must be at least {minimum} characters",));
    }
    if secret.chars().count() > 512 {
        return Err(anyhow!("{label} cannot exceed 512 characters"));
    }
    let confirmation =
        rpassword::prompt_password(&confirm_prompt).context("read secret confirmation")?;
    if secret != confirmation {
        return Err(anyhow!("{label} confirmation did not match"));
    }
    let hash = Argon2idHasher::default()
        .hash(&secret)
        .context("hash secret")?;
    println!("{hash}");
    Ok(())
}

fn generate_jwt_keys(out_dir: &PathBuf, bits: usize, force: bool) -> anyhow::Result<()> {
    if bits < 2048 {
        return Err(anyhow!("--bits must be >= 2048"));
    }
    std::fs::create_dir_all(out_dir).with_context(|| format!("create {}", out_dir.display()))?;
    let priv_path = out_dir.join("jwt_private.pem");
    let pub_path = out_dir.join("jwt_public.pem");
    if !force && (priv_path.exists() || pub_path.exists()) {
        return Err(anyhow!(
            "{} or {} already exists; pass --force to overwrite",
            priv_path.display(),
            pub_path.display()
        ));
    }

    tracing::info!(bits, "generating RSA keypair (this can take a few seconds)");
    let mut rng = rand::thread_rng();
    let priv_key = RsaPrivateKey::new(&mut rng, bits).context("rsa keygen")?;
    let pub_key = RsaPublicKey::from(&priv_key);

    let priv_pem = priv_key
        .to_pkcs8_pem(LineEnding::LF)
        .context("encode private key")?;
    let pub_pem = pub_key
        .to_public_key_pem(LineEnding::LF)
        .context("encode public key")?;

    std::fs::write(&priv_path, priv_pem.as_bytes())
        .with_context(|| format!("write {}", priv_path.display()))?;
    std::fs::write(&pub_path, pub_pem.as_bytes())
        .with_context(|| format!("write {}", pub_path.display()))?;

    // Restrict permissions on the private key (best-effort; ignored on Windows).
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = std::fs::metadata(&priv_path)?.permissions();
        perms.set_mode(0o600);
        std::fs::set_permissions(&priv_path, perms)?;
    }

    println!("wrote {}", priv_path.display());
    println!("wrote {}", pub_path.display());
    Ok(())
}

async fn seed_doc(
    workspace_id: Uuid,
    owner_user_id: Uuid,
    name: String,
    page: String,
    text: String,
    take_snapshot: bool,
) -> anyhow::Result<()> {
    let pg_cfg = PgConfig::from_env().context("PgConfig")?;
    let redis_cfg = RedisConfig::from_env().context("RedisConfig")?;
    let s3_cfg = S3Config::from_env().context("S3Config")?;

    let pg = pg::connect(&pg_cfg).await?;
    let redis = redis_storage::connect(&redis_cfg)?;
    let s3_client = s3::connect(&s3_cfg);
    s3::ensure_bucket(&s3_client, &s3_cfg.bucket_docs).await?;

    let document_id = Uuid::now_v7();
    sqlx::query!(
        r#"
        INSERT INTO documents (id, workspace_id, name, owner_user_id, storage_bucket)
        VALUES ($1, $2, $3, $4, $5)
        "#,
        document_id,
        workspace_id,
        name,
        owner_user_id,
        s3_cfg.bucket_docs
    )
    .execute(&pg)
    .await
    .context("insert document row")?;

    let store = S3PgDocStore::new(pg.clone(), s3_client, redis, s3_cfg.bucket_docs.clone());

    // Compose one Yrs update that inserts the text payload.
    let client_doc = Doc::new();
    let pre_sv = client_doc.transact().state_vector();
    {
        let mut txn = client_doc.transact_mut();
        let t = txn.get_or_insert_text("text");
        t.insert(&mut txn, 0, &text);
    }
    let update_bytes = client_doc.transact().encode_state_as_update_v2(&pre_sv);

    let append = store
        .append_update(workspace_id, document_id, &page, 0, 0, &update_bytes)
        .await?;
    println!(
        "seeded document {document_id} (page={page}) at batch_seq={}",
        append.batch_seq
    );

    if take_snapshot {
        let loaded = store.load_subdoc(workspace_id, document_id, &page).await?;
        let snap = store
            .snapshot(
                workspace_id,
                document_id,
                &page,
                &loaded.doc,
                loaded.latest_seq_applied,
            )
            .await?;
        println!(
            "snapshot @ seq={}, bytes={}",
            snap.snapshot_seq, snap.bytes_written
        );
    }

    // Round-trip sanity print so the operator sees the recovered text.
    let recovered = store.load_subdoc(workspace_id, document_id, &page).await?;
    let recovered_text = {
        let txn = recovered.doc.transact();
        let t = txn
            .get_text("text")
            .ok_or_else(|| anyhow!("missing text"))?;
        t.get_string(&txn)
    };
    println!("recovered text: {recovered_text:?}");
    Ok(())
}

/// Stable namespace for all dev-seed UUIDv5 derivations. Changing this string
/// would re-key every seeded entity, so it is intentionally fixed.
const SEED_NAMESPACE_LABEL: &[u8] = b"figma-viewer.dev-seed";
const SEED_PASSWORD: &str = "password1234";

fn seed_namespace() -> Uuid {
    // Derive a per-app namespace from the well-known DNS namespace so that
    // we don't collide with any other UUIDv5 usage in the codebase.
    Uuid::new_v5(&Uuid::NAMESPACE_DNS, SEED_NAMESPACE_LABEL)
}

fn seed_uuid(kind: &str, key: &str) -> Uuid {
    let mut buf = String::with_capacity(kind.len() + 1 + key.len());
    buf.push_str(kind);
    buf.push(':');
    buf.push_str(key);
    Uuid::new_v5(&seed_namespace(), buf.as_bytes())
}

struct SeedUser {
    id: Uuid,
    email: &'static str,
    display_name: &'static str,
    role: figma_domain::tenancy::WorkspaceRole,
}

async fn seed_dev_dataset() -> anyhow::Result<()> {
    use figma_domain::tenancy::WorkspaceRole;

    let cfg = PgConfig::from_env().context("load PgConfig")?;
    let pool = pg::connect(&cfg).await?;

    // --- Users -----------------------------------------------------------
    let hasher = Argon2idHasher::default();
    let users = [
        SeedUser {
            id: seed_uuid("user", "owner@figma.local"),
            email: "owner@figma.local",
            display_name: "Demo Owner",
            role: WorkspaceRole::Owner,
        },
        SeedUser {
            id: seed_uuid("user", "editor@figma.local"),
            email: "editor@figma.local",
            display_name: "Demo Editor",
            role: WorkspaceRole::Editor,
        },
        SeedUser {
            id: seed_uuid("user", "viewer@figma.local"),
            email: "viewer@figma.local",
            display_name: "Demo Viewer",
            role: WorkspaceRole::Viewer,
        },
    ];

    let mut users_created = 0u64;
    for u in &users {
        // Hash inside the loop so that a user that already exists doesn't
        // pay the argon2 cost — but we always need *some* hash to pass NOT
        // NULL via the INSERT. So: cheap presence check first.
        let exists: Option<(Uuid,)> =
            sqlx::query_as("SELECT id FROM users WHERE email = $1::citext")
                .bind(u.email)
                .fetch_optional(&pool)
                .await
                .context("check existing user")?;
        if exists.is_some() {
            // These deterministic development identities are an explicit
            // trusted provisioning path.  Upgrade only the known seed rows;
            // migration 0071 intentionally performs no blanket backfill.
            sqlx::query(
                r#"
                UPDATE users
                SET email_verified_at = COALESCE(email_verified_at, now())
                WHERE email = $1::citext
                "#,
            )
            .bind(u.email)
            .execute(&pool)
            .await
            .with_context(|| format!("verify seeded user {}", u.email))?;
            continue;
        }
        let hash = hasher.hash(SEED_PASSWORD).context("hash seed password")?;
        let inserted = sqlx::query(
            r#"
            INSERT INTO users (
                id, email, password_hash, display_name, email_verified_at
            )
            VALUES ($1, $2::citext, $3, $4, now())
            ON CONFLICT (email) DO NOTHING
            "#,
        )
        .bind(u.id)
        .bind(u.email)
        .bind(hash.as_bytes())
        .bind(u.display_name)
        .execute(&pool)
        .await
        .with_context(|| format!("insert user {}", u.email))?;
        users_created += inserted.rows_affected();
    }

    // Owner row drives the workspace owner and the per-row author of docs.
    let owner = users
        .iter()
        .find(|u| matches!(u.role, WorkspaceRole::Owner))
        .expect("seed always contains an owner");

    // --- Workspace -------------------------------------------------------
    let workspace_id = seed_uuid("workspace", "Demo Workspace");
    let workspace_existed: bool =
        sqlx::query_scalar(r#"SELECT EXISTS (SELECT 1 FROM workspaces WHERE id = $1)"#)
            .bind(workspace_id)
            .fetch_one(&pool)
            .await
            .context("probe demo workspace")?;

    let mut workspace_created = false;
    if !workspace_existed {
        // Belt-and-suspenders: if a workspace with this exact name already
        // exists for this owner (e.g. seeded by hand previously), reuse it
        // instead of creating a duplicate. We can't reuse its id directly
        // because deterministic ids are derived from the *name*, so we just
        // skip creation in that case and rely on the existing one for
        // membership wiring below.
        let existing_by_name: Option<(Uuid,)> = sqlx::query_as(
            r#"
            SELECT w.id
            FROM workspaces w
            JOIN workspace_members m
              ON m.workspace_id = w.id AND m.user_id = $1 AND m.role = 'owner'
            WHERE w.name = $2 AND w.deleted_at IS NULL
            LIMIT 1
            "#,
        )
        .bind(owner.id)
        .bind("Demo Workspace")
        .fetch_optional(&pool)
        .await
        .context("probe demo workspace by name")?;

        if existing_by_name.is_none() {
            sqlx::query(
                r#"
                INSERT INTO workspaces (id, name, plan)
                VALUES ($1, $2, 'professional')
                ON CONFLICT (id) DO NOTHING
                "#,
            )
            .bind(workspace_id)
            .bind("Demo Workspace")
            .execute(&pool)
            .await
            .context("insert demo workspace")?;
            workspace_created = true;
        }
    }

    // --- Workspace members ----------------------------------------------
    let mut members_count = 0u64;
    for u in &users {
        let res = sqlx::query(
            r#"
            INSERT INTO workspace_members (workspace_id, user_id, role)
            VALUES ($1, $2, $3)
            ON CONFLICT (workspace_id, user_id) DO NOTHING
            "#,
        )
        .bind(workspace_id)
        .bind(u.id)
        .bind(u.role.as_str())
        .execute(&pool)
        .await
        .with_context(|| format!("upsert member {}", u.email))?;
        members_count += res.rows_affected();
    }
    // Always report 3 logical members even if zero new rows were inserted —
    // the "members: 3" line means the workspace has 3 demo members.
    let total_members: i64 = sqlx::query_scalar(
        r#"SELECT COUNT(*) FROM workspace_members WHERE workspace_id = $1 AND user_id = ANY($2)"#,
    )
    .bind(workspace_id)
    .bind(users.iter().map(|u| u.id).collect::<Vec<_>>())
    .fetch_one(&pool)
    .await
    .context("count seeded members")?;
    let _ = members_count; // tracked above for debug only

    // --- Projects --------------------------------------------------------
    let project_names = ["Marketing site", "Product redesign", "Brand library"];
    let mut project_ids: Vec<(Uuid, &'static str)> = Vec::with_capacity(project_names.len());
    let mut projects_created = 0u64;
    for &name in &project_names {
        let id = seed_uuid("project", name);
        let res = sqlx::query(
            r#"
            INSERT INTO projects (id, workspace_id, name)
            VALUES ($1, $2, $3)
            ON CONFLICT (id) DO NOTHING
            "#,
        )
        .bind(id)
        .bind(workspace_id)
        .bind(name)
        .execute(&pool)
        .await
        .with_context(|| format!("insert project {name}"))?;
        projects_created += res.rows_affected();
        project_ids.push((id, name));
    }

    // --- Documents (3 per project) --------------------------------------
    // Owner-mixed so the membership matrix actually exercises authorship.
    let doc_titles = ["Homepage", "About page", "Blog post"];
    let owners_rotation = [
        users[0].id, // owner
        users[1].id, // editor
        users[2].id, // viewer
    ];
    let mut documents_created = 0u64;
    let mut total_docs = 0u64;
    for (proj_id, proj_name) in &project_ids {
        for (i, title) in doc_titles.iter().enumerate() {
            let key = format!("{proj_name}/{i}/{title}");
            let doc_id = seed_uuid("document", &key);
            let owner_id = owners_rotation[i % owners_rotation.len()];
            let res = sqlx::query(
                r#"
                INSERT INTO documents (id, workspace_id, project_id, name, owner_user_id)
                VALUES ($1, $2, $3, $4, $5)
                ON CONFLICT (id) DO NOTHING
                "#,
            )
            .bind(doc_id)
            .bind(workspace_id)
            .bind(proj_id)
            .bind(*title)
            .bind(owner_id)
            .execute(&pool)
            .await
            .with_context(|| format!("insert document {title} in {proj_name}"))?;
            documents_created += res.rows_affected();
            total_docs += 1;
        }
    }

    // --- Drafts (project_id NULL, 2 docs owned by Owner) ----------------
    let draft_titles = ["Sketches", "Notes"];
    for title in draft_titles {
        let key = format!("draft/{title}");
        let doc_id = seed_uuid("document", &key);
        let res = sqlx::query(
            r#"
            INSERT INTO documents (id, workspace_id, project_id, name, owner_user_id)
            VALUES ($1, $2, NULL, $3, $4)
            ON CONFLICT (id) DO NOTHING
            "#,
        )
        .bind(doc_id)
        .bind(workspace_id)
        .bind(title)
        .bind(owner.id)
        .execute(&pool)
        .await
        .with_context(|| format!("insert draft {title}"))?;
        documents_created += res.rows_affected();
        total_docs += 1;
    }

    // --- Summary --------------------------------------------------------
    let ws_status = if workspace_created {
        "created"
    } else {
        "exists"
    };
    println!("\u{2713} Seeded:");
    println!("  users: {users_created} new ({} total)", users.len());
    println!("  workspace: Demo Workspace ({ws_status})");
    println!("  members: {total_members}");
    println!(
        "  projects: {projects_created} new ({} total)",
        project_names.len()
    );
    println!("  documents: {documents_created} new ({total_docs} total)");
    println!();
    println!("Login as:");
    println!("  owner@figma.local / {SEED_PASSWORD}");
    println!("  editor@figma.local / {SEED_PASSWORD}");
    println!("  viewer@figma.local / {SEED_PASSWORD}");

    Ok(())
}

/// Pretty-print one consistency check result.
///
/// `ids` is a list of already-formatted identifier strings (one per offending
/// row). When zero, prints a green-tick line; otherwise a warning line and the
/// first 5 ids. Returns true if the check found at least one issue.
fn report_check(n: usize, name: &str, ids: &[String]) -> bool {
    if ids.is_empty() {
        println!("\u{2713} Check {n}: {name}");
        false
    } else {
        println!("\u{26A0} Check {n}: {name} \u{2014} found {}", ids.len());
        for id in ids.iter().take(5) {
            println!("    {id}");
        }
        if ids.len() > 5 {
            println!("    \u{2026} (+{} more)", ids.len() - 5);
        }
        true
    }
}

async fn verify_db_consistency() -> anyhow::Result<()> {
    let cfg = PgConfig::from_env().context("load PgConfig")?;
    let pool = pg::connect(&cfg).await?;

    let mut checks_passed = 0usize;
    let mut checks_failed = 0usize;
    let mut total_issues = 0usize;

    let mut tally = |has_issues: bool, count: usize| {
        if has_issues {
            checks_failed += 1;
            total_issues += count;
        } else {
            checks_passed += 1;
        }
    };

    // 1. Documents in deleted workspaces.
    let rows: Vec<(Uuid, Uuid)> = sqlx::query_as(
        r#"
        SELECT d.id, d.workspace_id
        FROM documents d
        JOIN workspaces w ON w.id = d.workspace_id
        WHERE w.deleted_at IS NOT NULL AND d.deleted_at IS NULL
        "#,
    )
    .fetch_all(&pool)
    .await
    .context("check 1: documents in deleted workspaces")?;
    let ids: Vec<String> = rows
        .iter()
        .map(|(id, ws)| format!("document={id} workspace={ws}"))
        .collect();
    let bad = report_check(1, "Documents in deleted workspaces", &ids);
    tally(bad, ids.len());

    // 2. Documents owned by non-members.
    let rows: Vec<(Uuid, Uuid, Uuid)> = sqlx::query_as(
        r#"
        SELECT d.id, d.owner_user_id, d.workspace_id
        FROM documents d
        WHERE NOT EXISTS (
            SELECT 1 FROM workspace_members
            WHERE workspace_id = d.workspace_id
              AND user_id = d.owner_user_id
        )
          AND d.deleted_at IS NULL
        "#,
    )
    .fetch_all(&pool)
    .await
    .context("check 2: documents owned by non-members")?;
    let ids: Vec<String> = rows
        .iter()
        .map(|(id, uid, ws)| format!("document={id} owner={uid} workspace={ws}"))
        .collect();
    let bad = report_check(2, "Documents owned by non-members", &ids);
    tally(bad, ids.len());

    // 3. Snapshots orphaned from documents.
    let rows: Vec<(Uuid, i64)> = sqlx::query_as(
        r#"
        SELECT document_id, snapshot_seq
        FROM document_snapshots
        WHERE document_id NOT IN (SELECT id FROM documents)
        "#,
    )
    .fetch_all(&pool)
    .await
    .context("check 3: snapshots orphaned from documents")?;
    let ids: Vec<String> = rows
        .iter()
        .map(|(doc, seq)| format!("document={doc} snapshot_seq={seq}"))
        .collect();
    let bad = report_check(3, "Snapshots orphaned from documents", &ids);
    tally(bad, ids.len());

    // 4. Workspace members with deleted users.
    let rows: Vec<(Uuid, Uuid)> = sqlx::query_as(
        r#"
        SELECT workspace_id, user_id
        FROM workspace_members
        WHERE user_id NOT IN (SELECT id FROM users)
        "#,
    )
    .fetch_all(&pool)
    .await
    .context("check 4: workspace members with deleted users")?;
    let ids: Vec<String> = rows
        .iter()
        .map(|(ws, uid)| format!("workspace={ws} user={uid}"))
        .collect();
    let bad = report_check(4, "Workspace members with deleted users", &ids);
    tally(bad, ids.len());

    // 5. Projects in deleted workspaces.
    let rows: Vec<(Uuid, Uuid)> = sqlx::query_as(
        r#"
        SELECT p.id, p.workspace_id
        FROM projects p
        JOIN workspaces w ON w.id = p.workspace_id
        WHERE w.deleted_at IS NOT NULL AND p.deleted_at IS NULL
        "#,
    )
    .fetch_all(&pool)
    .await
    .context("check 5: projects in deleted workspaces")?;
    let ids: Vec<String> = rows
        .iter()
        .map(|(id, ws)| format!("project={id} workspace={ws}"))
        .collect();
    let bad = report_check(5, "Projects in deleted workspaces", &ids);
    tally(bad, ids.len());

    // 6. Orphan share_tokens (point at non-existent docs).
    let rows: Vec<(Uuid, Uuid)> = sqlx::query_as(
        r#"
        SELECT id, document_id
        FROM share_tokens
        WHERE document_id NOT IN (SELECT id FROM documents)
        "#,
    )
    .fetch_all(&pool)
    .await
    .context("check 6: orphan share_tokens")?;
    let ids: Vec<String> = rows
        .iter()
        .map(|(id, doc)| format!("share_token={id} document={doc}"))
        .collect();
    let bad = report_check(6, "Orphan share_tokens", &ids);
    tally(bad, ids.len());

    // 7. Orphan comments.
    let rows: Vec<(Uuid,)> = sqlx::query_as(
        r#"
        SELECT id
        FROM comments
        WHERE document_id NOT IN (SELECT id FROM documents)
        "#,
    )
    .fetch_all(&pool)
    .await
    .context("check 7: orphan comments")?;
    let ids: Vec<String> = rows.iter().map(|(id,)| format!("comment={id}")).collect();
    let bad = report_check(7, "Orphan comments", &ids);
    tally(bad, ids.len());

    // 8. Stuck job_executions. Cast started_at to text so we don't have to
    // pull chrono into this crate's direct deps just to format the timestamp.
    let rows: Vec<(Uuid, String, String)> = sqlx::query_as(
        r#"
        SELECT id, kind, started_at::text
        FROM job_executions
        WHERE status IN ('queued', 'in_progress')
          AND started_at < now() - interval '24 hours'
        "#,
    )
    .fetch_all(&pool)
    .await
    .context("check 8: stuck job_executions")?;
    let ids: Vec<String> = rows
        .iter()
        .map(|(id, kind, started)| format!("job={id} kind={kind} started_at={started}"))
        .collect();
    let bad = report_check(8, "Stuck job_executions", &ids);
    tally(bad, ids.len());

    println!();
    println!("{checks_passed} checks passed, {total_issues} issues found.");

    if checks_failed > 0 {
        std::process::exit(1);
    }
    Ok(())
}

/// Pretty-print a byte count as `B` / `KB` / `MB` / `GB`. Base-1024
/// units, mirroring the `human_bytes` helper used by
/// `figma_api::admin::get_metrics` so storage figures here line up
/// with what the admin UI displays.
fn humanize_bytes(b: i64) -> String {
    const KB: f64 = 1024.0;
    let bf = b as f64;
    if bf < KB {
        format!("{} B", b)
    } else if bf < KB * KB {
        format!("{:.1} KB", bf / KB)
    } else if bf < KB * KB * KB {
        format!("{:.1} MB", bf / (KB * KB))
    } else {
        format!("{:.2} GB", bf / (KB * KB * KB))
    }
}

/// One fixed-width row of the `stats` table.
///
/// `notes` is rendered inside parentheses when present (e.g.
/// `"123 live, 4 deleted"`) and elided entirely when empty so we
/// don't show an awkward `()` for tables without aggregates.
fn print_stats_row(table: &str, rows: i64, notes: &str) {
    if notes.is_empty() {
        println!("{:25} {:>10}", table, rows);
    } else {
        println!("{:25} {:>10}  ({})", table, rows, notes);
    }
}

/// Print row counts + a few aggregates per table. One SQL query per
/// table — each pulls the row count and (where useful) a couple of
/// `FILTER`-aggregated splits in the same statement so we make at
/// most ~20 round-trips against PG total.
async fn stats() -> anyhow::Result<()> {
    let cfg = PgConfig::from_env().context("load PgConfig")?;
    let pool = pg::connect(&cfg).await?;

    println!("{:25} {:>10}  {}", "TABLE", "ROWS", "NOTES");
    println!("{}", "-".repeat(70));

    // --- users -----------------------------------------------------------
    let r = sqlx::query!(
        r#"
        SELECT COUNT(*)                                             AS "n!: i64",
               COUNT(*) FILTER (WHERE avatar_url IS NOT NULL)       AS "with_avatar!: i64",
               COUNT(*) FILTER (WHERE totp_enabled_at IS NOT NULL)  AS "with_totp!: i64"
        FROM users
        "#
    )
    .fetch_one(&pool)
    .await
    .context("count users")?;
    print_stats_row(
        "users",
        r.n,
        &format!(
            "{} with avatar_url, {} with totp_enabled_at",
            r.with_avatar, r.with_totp
        ),
    );

    // --- workspaces ------------------------------------------------------
    let r = sqlx::query!(
        r#"
        SELECT COUNT(*)                                       AS "n!: i64",
               COUNT(*) FILTER (WHERE deleted_at IS NULL)     AS "live!: i64",
               COUNT(*) FILTER (WHERE deleted_at IS NOT NULL) AS "deleted!: i64"
        FROM workspaces
        "#
    )
    .fetch_one(&pool)
    .await
    .context("count workspaces")?;
    print_stats_row(
        "workspaces",
        r.n,
        &format!("{} live, {} deleted", r.live, r.deleted),
    );

    // --- workspace_members ----------------------------------------------
    let r = sqlx::query!(r#"SELECT COUNT(*) AS "n!: i64" FROM workspace_members"#)
        .fetch_one(&pool)
        .await
        .context("count workspace_members")?;
    print_stats_row("workspace_members", r.n, "");

    // --- projects --------------------------------------------------------
    let r = sqlx::query!(
        r#"
        SELECT COUNT(*)                                                       AS "n!: i64",
               COUNT(*) FILTER (WHERE deleted_at IS NULL
                                  AND archived_at IS NULL)                    AS "live!: i64",
               COUNT(*) FILTER (WHERE archived_at IS NOT NULL
                                  AND deleted_at IS NULL)                     AS "archived!: i64"
        FROM projects
        "#
    )
    .fetch_one(&pool)
    .await
    .context("count projects")?;
    print_stats_row(
        "projects",
        r.n,
        &format!("{} live, {} archived", r.live, r.archived),
    );

    // --- documents -------------------------------------------------------
    // Drafts = live with no project; matches the convention in
    // `figma_api::admin::get_metrics` (drafts split).
    let r = sqlx::query!(
        r#"
        SELECT COUNT(*)                                                                      AS "n!: i64",
               COUNT(*) FILTER (WHERE deleted_at IS NULL AND project_id IS NOT NULL)         AS "live!: i64",
               COUNT(*) FILTER (WHERE deleted_at IS NOT NULL)                                AS "trashed!: i64",
               COUNT(*) FILTER (WHERE deleted_at IS NULL AND project_id IS NULL)             AS "drafts!: i64"
        FROM documents
        "#
    )
    .fetch_one(&pool)
    .await
    .context("count documents")?;
    print_stats_row(
        "documents",
        r.n,
        &format!(
            "{} live, {} trashed, {} drafts",
            r.live, r.trashed, r.drafts
        ),
    );

    // --- document_snapshots ---------------------------------------------
    let r = sqlx::query!(
        r#"
        SELECT COUNT(*)                          AS "n!: i64",
               COALESCE(SUM(byte_len), 0)::BIGINT AS "bytes!: i64"
        FROM document_snapshots
        "#
    )
    .fetch_one(&pool)
    .await
    .context("count document_snapshots")?;
    print_stats_row(
        "document_snapshots",
        r.n,
        &format!("storage bytes: {} total", humanize_bytes(r.bytes)),
    );

    // --- comments --------------------------------------------------------
    let r = sqlx::query!(
        r#"
        SELECT COUNT(*)                                       AS "n!: i64",
               COUNT(*) FILTER (WHERE resolved_at IS NULL)    AS "unresolved!: i64"
        FROM comments
        "#
    )
    .fetch_one(&pool)
    .await
    .context("count comments")?;
    print_stats_row("comments", r.n, &format!("{} unresolved", r.unresolved));

    // --- comment_reactions ----------------------------------------------
    let r = sqlx::query!(r#"SELECT COUNT(*) AS "n!: i64" FROM comment_reactions"#)
        .fetch_one(&pool)
        .await
        .context("count comment_reactions")?;
    print_stats_row("comment_reactions", r.n, "");

    // --- notifications --------------------------------------------------
    let r = sqlx::query!(
        r#"
        SELECT COUNT(*)                                   AS "n!: i64",
               COUNT(*) FILTER (WHERE read_at IS NULL)    AS "unread!: i64"
        FROM notifications
        "#
    )
    .fetch_one(&pool)
    .await
    .context("count notifications")?;
    print_stats_row("notifications", r.n, &format!("{} unread", r.unread));

    // --- workspace_invites ----------------------------------------------
    // "Pending" mirrors the partial-index predicate in 0016: not yet
    // accepted, not cancelled, and still inside the expiry window.
    let r = sqlx::query!(
        r#"
        SELECT COUNT(*)                                                AS "n!: i64",
               COUNT(*) FILTER (WHERE accepted_at IS NULL
                                  AND cancelled_at IS NULL
                                  AND expires_at > now())              AS "pending!: i64"
        FROM workspace_invites
        "#
    )
    .fetch_one(&pool)
    .await
    .context("count workspace_invites")?;
    print_stats_row("workspace_invites", r.n, &format!("{} pending", r.pending));

    // --- workspace_invite_links -----------------------------------------
    let r = sqlx::query!(
        r#"
        SELECT COUNT(*)                            AS "n!: i64",
               COUNT(*) FILTER (WHERE enabled)     AS "enabled!: i64"
        FROM workspace_invite_links
        "#
    )
    .fetch_one(&pool)
    .await
    .context("count workspace_invite_links")?;
    print_stats_row(
        "workspace_invite_links",
        r.n,
        &format!("{} enabled", r.enabled),
    );

    // --- workspace_audit_log --------------------------------------------
    let r = sqlx::query!(
        r#"
        SELECT COUNT(*)                                                       AS "n!: i64",
               COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours') AS "last_24h!: i64"
        FROM workspace_audit_log
        "#
    )
    .fetch_one(&pool)
    .await
    .context("count workspace_audit_log")?;
    print_stats_row(
        "workspace_audit_log",
        r.n,
        &format!("last 24h: {}", r.last_24h),
    );

    // --- share_tokens ---------------------------------------------------
    // "Active" matches the share_tokens_doc_active_idx partial index
    // (revoked_at IS NULL) and respects optional expiry.
    let r = sqlx::query!(
        r#"
        SELECT COUNT(*)                                                AS "n!: i64",
               COUNT(*) FILTER (WHERE revoked_at IS NULL
                                  AND (expires_at IS NULL
                                       OR expires_at > now()))         AS "active!: i64"
        FROM share_tokens
        "#
    )
    .fetch_one(&pool)
    .await
    .context("count share_tokens")?;
    print_stats_row("share_tokens", r.n, &format!("{} active", r.active));

    // --- document_stars -------------------------------------------------
    let r = sqlx::query!(r#"SELECT COUNT(*) AS "n!: i64" FROM document_stars"#)
        .fetch_one(&pool)
        .await
        .context("count document_stars")?;
    print_stats_row("document_stars", r.n, "");

    // --- user_notification_prefs ----------------------------------------
    let r = sqlx::query!(r#"SELECT COUNT(*) AS "n!: i64" FROM user_notification_prefs"#)
        .fetch_one(&pool)
        .await
        .context("count user_notification_prefs")?;
    print_stats_row("user_notification_prefs", r.n, "");

    // --- oauth_apps -----------------------------------------------------
    let r = sqlx::query!(r#"SELECT COUNT(*) AS "n!: i64" FROM oauth_apps"#)
        .fetch_one(&pool)
        .await
        .context("count oauth_apps")?;
    print_stats_row("oauth_apps", r.n, "");

    // --- job_executions -------------------------------------------------
    // Note: the table's CHECK constraint allows only
    // {'in_progress','completed','failed'} — no separate 'queued'
    // state, so we report `in_progress` as the in-flight bucket.
    let r = sqlx::query!(
        r#"
        SELECT COUNT(*)                                            AS "n!: i64",
               COUNT(*) FILTER (WHERE status = 'completed')        AS "completed!: i64",
               COUNT(*) FILTER (WHERE status = 'failed')           AS "failed!: i64",
               COUNT(*) FILTER (WHERE status = 'in_progress')      AS "in_progress!: i64"
        FROM job_executions
        "#
    )
    .fetch_one(&pool)
    .await
    .context("count job_executions")?;
    print_stats_row(
        "job_executions",
        r.n,
        &format!(
            "{} completed, {} failed, {} in_progress",
            r.completed, r.failed, r.in_progress
        ),
    );

    // --- sessions -------------------------------------------------------
    let r = sqlx::query!(r#"SELECT COUNT(*) AS "n!: i64" FROM sessions"#)
        .fetch_one(&pool)
        .await
        .context("count sessions")?;
    print_stats_row("sessions", r.n, "");

    Ok(())
}

// Keep these imports referenced even when unused by other paths.
#[allow(dead_code)]
fn _link_yrs_decoder() {
    let _ = Update::decode_v2(&[][..]);
    let _ = StateVector::default();
}
