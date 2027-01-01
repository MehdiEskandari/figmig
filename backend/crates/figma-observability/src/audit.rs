//! Security audit log + business-KPI metric counters.
//!
//! Two surfaces, both opt-in by handlers:
//!
//! - [`record_security_event`] emits a structured `tracing::info!`
//!   on the dedicated `security_audit` target. Operators can route
//!   that target to a hardened sink (Loki / Splunk / Elastic) for
//!   long-term retention separate from generic app logs. Every
//!   call carries a stable `action` discriminator (e.g.
//!   `session.revoked`, `pat.created`, `share.granted`) plus a
//!   minimum-viable evidence bundle: who did it, when, on what.
//!
//! - The `count_*` helpers mint Prometheus counters under a
//!   consistent `figma_<domain>_<verb>_total` naming so dashboards
//!   and SLOs read uniformly. The counters share the same recorder
//!   the M11 HTTP middleware uses.
//!
//! ## Naming rules
//!
//! - `action`: `<domain>.<past_tense_verb>`. Examples:
//!     - `auth.login` / `auth.logout` / `auth.refresh`
//!     - `auth.session.revoked`
//!     - `pat.created` / `pat.revoked`
//!     - `oauth.app.created` / `oauth.token.granted` / `oauth.token.revoked`
//!     - `totp.enabled` / `totp.disabled`
//!     - `share.granted` / `share.revoked` / `share.self_left`
//!     - `workspace.member.added` / `workspace.member.removed`
//!     - `workspace.invite.created` / `workspace.invite.accepted`
//!     - `workspace.plan.changed`
//!
//! - Counter names: `figma_<domain>_<action>_total`, label set kept
//!   tight (at most one cardinality-bounded dimension such as
//!   `kind`, `role`, or `plan`). No user_id / doc_id labels — those
//!   blow up cardinality. They live in the audit log instead.

/// Structured payload for a single security-relevant event. Caller
/// builds one of these and hands it to [`record_security_event`];
/// the tracing layer serializes it as JSON.
pub struct SecurityEvent<'a> {
    /// `<domain>.<verb>` per the naming rules above.
    pub action: &'a str,
    /// Caller principal's user id, if known. None for anonymous
    /// flows (e.g. failed login before resolve).
    pub actor_user_id: Option<uuid::Uuid>,
    /// Object the action targets — a doc id, workspace id, share
    /// principal id, etc. Free-form on purpose because the table
    /// the row lives in is implicit in `action`.
    pub target: Option<String>,
    /// Optional extra key=value pairs the caller wants in the log
    /// line. Use sparingly — the structured fields above cover
    /// the audit-relevant bits.
    pub note: Option<&'a str>,
}

/// Emit a single security audit log line. Uses the `security_audit`
/// tracing target so operators can route just these via
/// `RUST_LOG=security_audit=info` (or filter them out of the app
/// log entirely with `RUST_LOG=info,security_audit=off`).
pub fn record_security_event(event: SecurityEvent<'_>) {
    let actor = event
        .actor_user_id
        .map(|id| id.to_string())
        .unwrap_or_default();
    let target = event.target.unwrap_or_default();
    let note = event.note.unwrap_or_default();
    // We pass the discriminator as a *value* not a static label so
    // a single dispatcher pipeline can fan based on `action`.
    tracing::info!(
        target: "security_audit",
        action = %event.action,
        actor = %actor,
        target_id = %target,
        note = %note,
    );
}

/// Bump a domain counter. Always 1 per call — the helper exists so
/// each handler doesn't have to remember the naming convention.
pub fn count_event(metric: &'static str) {
    metrics::counter!(metric).increment(1);
}

/// Bump a domain counter with a single label dimension (e.g.
/// `role="editor"`). Cardinality stays bounded because labels are
/// drawn from a small allowlist in the caller.
pub fn count_event_kind(metric: &'static str, kind_key: &'static str, kind_value: String) {
    metrics::counter!(metric, kind_key => kind_value).increment(1);
}
