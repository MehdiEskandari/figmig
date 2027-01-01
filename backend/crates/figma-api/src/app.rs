//! Router assembly. Exposed via the library so integration tests can
//! drive the same router used by the binary.

use axum::http::{HeaderName, HeaderValue, Method};
use axum::routing::{delete, get, patch, post};
use axum::{middleware, Router};
use figma_observability::metrics as obs_metrics;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::trace::TraceLayer;

use crate::state::AppState;
use crate::{
    admin, app_admin, app_admin_ops, app_settings, audit, billing, branches, comments,
    document_edit_requests, documents, email_verification, groups, handlers, invites, job_assets,
    jobs, members, notification_prefs, notifications, oauth, oauth_login, ops, organizations,
    phone_auth, plugins, project_members, project_stars, projects, realtime_tickets, seat_requests,
    share, stars, tokens, totp, ui_prefs, webhooks, workspaces,
};

/// Build the CORS layer from `CORS_ALLOWED_ORIGINS` (comma-
/// separated). A missing value, an invalid origin, or `*` disables
/// cross-origin access. Local and production clients that need CORS must opt
/// into an exact origin; same-origin requests do not need this header.
///
/// In production, set an explicit allowlist like
/// `CORS_ALLOWED_ORIGINS=https://app.figma.local,https://figma.local`
/// and the layer will mirror those origins on each response.
fn cors_layer() -> CorsLayer {
    let raw = std::env::var("CORS_ALLOWED_ORIGINS").unwrap_or_default();
    let entries: Vec<String> = raw
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .collect();

    let methods = [
        Method::GET,
        Method::POST,
        Method::PUT,
        Method::PATCH,
        Method::DELETE,
        Method::OPTIONS,
    ];

    if entries.is_empty() {
        tracing::warn!("CORS_ALLOWED_ORIGINS unset; cross-origin API access is disabled");
        return CorsLayer::new();
    }
    if entries.iter().any(|entry| entry == "*") {
        tracing::error!(
            "CORS_ALLOWED_ORIGINS cannot contain '*'; cross-origin API access is disabled"
        );
        return CorsLayer::new();
    }

    let origins: Vec<HeaderValue> = entries
        .iter()
        .filter_map(|s| HeaderValue::from_str(s).ok())
        .collect();
    if origins.len() != entries.len() {
        tracing::error!(
            "CORS_ALLOWED_ORIGINS contains an invalid header value; cross-origin API access is disabled"
        );
        return CorsLayer::new();
    }
    CorsLayer::new()
        .allow_origin(AllowOrigin::list(origins))
        .allow_methods(methods)
        .allow_credentials(true)
        .allow_headers([
            axum::http::header::AUTHORIZATION,
            axum::http::header::CONTENT_TYPE,
            HeaderName::from_static("x-figma-admin-session"),
        ])
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        // ── Ops: liveness, readiness, metrics ───────────────────────
        // `/healthz` is the cheap liveness probe — wired here from
        // ops.rs but identical to the legacy `handlers::healthz`
        // route so existing healthcheck configs keep working.
        .route("/healthz", get(ops::healthz))
        // `/healthz/deep` probes each dependency (PG, Redis, NATS,
        // S3) with a 2s per-dep timeout and reports per-dependency
        // status + latency. Distinct from `/readyz`: this is for
        // operator dashboards / runbooks, not kubelet gating.
        .route("/healthz/deep", get(ops::healthz_deep))
        // Hand-curated OpenAPI 3.1 manifest of the HTTP surface.
        // No auth — SDK generators and docs UIs hit this directly.
        .route("/v1/openapi.json", get(ops::openapi))
        .route("/readyz", get(ops::readyz))
        .route("/metrics", get(obs_metrics::render_handler))
        // Private edge-auth target. The public nginx `/v1/` proxy cannot
        // reach this path directly; only internal auth subrequests use it.
        .route("/_internal/ops/verify", get(ops::verify_ops_bearer))
        .route(
            "/_internal/job-assets/verify",
            get(job_assets::verify_edge_session),
        )
        // Product-owner admin. This is not workspace admin and does
        // not use normal user sessions; every route is gated inside
        // `app_admin` by five deployment credentials followed by a
        // Telegram-delivered one-time code.
        .route("/v1/app-admin/login", post(app_admin::login))
        .route(
            "/v1/app-admin/login/telegram",
            post(app_admin::verify_telegram),
        )
        .route("/v1/app-admin/logout", post(app_admin::logout))
        .route("/v1/app-admin/session", get(app_admin::session))
        .route("/v1/app-admin/overview", get(app_admin_ops::overview))
        .route("/v1/app-admin/users", get(app_admin::list_users))
        .route("/v1/app-admin/users/{id}", patch(app_admin::update_user))
        .route(
            "/v1/app-admin/users/{id}/detail",
            get(app_admin_ops::user_detail),
        )
        .route(
            "/v1/app-admin/users/{id}/revoke-sessions",
            post(app_admin_ops::revoke_user_sessions),
        )
        .route(
            "/v1/app-admin/users/{id}/disable",
            post(app_admin::disable_user),
        )
        .route(
            "/v1/app-admin/users/{id}/enable",
            post(app_admin::enable_user),
        )
        .route(
            "/v1/app-admin/organizations",
            get(app_admin_ops::list_organizations),
        )
        .route(
            "/v1/app-admin/organizations/{id}",
            patch(app_admin_ops::update_organization),
        )
        .route(
            "/v1/app-admin/organizations/{id}/detail",
            get(app_admin_ops::organization_detail),
        )
        .route(
            "/v1/app-admin/workspaces",
            get(app_admin_ops::list_workspaces),
        )
        .route(
            "/v1/app-admin/workspaces/{id}",
            patch(app_admin_ops::update_workspace),
        )
        .route("/v1/app-admin/projects", get(app_admin_ops::list_projects))
        .route(
            "/v1/app-admin/projects/{id}",
            patch(app_admin_ops::update_project),
        )
        .route(
            "/v1/app-admin/projects/{id}/detail",
            get(app_admin_ops::project_detail),
        )
        .route(
            "/v1/app-admin/documents",
            get(app_admin_ops::list_documents),
        )
        .route(
            "/v1/app-admin/documents/{id}",
            patch(app_admin_ops::update_document),
        )
        .route("/v1/app-admin/jobs", get(app_admin_ops::list_jobs))
        .route("/v1/app-admin/jobs/{id}", delete(app_admin_ops::delete_job))
        .route("/v1/app-admin/access", get(app_admin_ops::list_access))
        .route(
            "/v1/app-admin/access/invites/{id}/cancel",
            post(app_admin_ops::cancel_invite),
        )
        .route(
            "/v1/app-admin/access/seat-requests/{id}/decide",
            post(app_admin_ops::decide_seat_request),
        )
        .route("/v1/app-admin/audit", get(app_admin_ops::list_audit))
        .route("/v1/app-admin/security", get(app_admin_ops::security))
        .route("/v1/app-admin/settings", get(app_settings::get_settings))
        .route(
            "/v1/app-admin/settings/general",
            axum::routing::put(app_settings::save_general),
        )
        .route(
            "/v1/app-admin/settings/sms",
            axum::routing::put(app_settings::save_sms),
        )
        .route(
            "/v1/app-admin/settings/sms/test",
            post(app_settings::test_sms),
        )
        .route(
            "/v1/app-admin/settings/billing",
            axum::routing::put(app_settings::save_billing),
        )
        .route(
            "/v1/app-admin/settings/billing/test",
            post(app_settings::test_billing),
        )
        .route(
            "/v1/app-admin/security/clear-rate-limits",
            post(app_admin_ops::clear_rate_limits),
        )
        .route(
            "/v1/app-admin/security/revoke-user-sessions",
            post(app_admin_ops::revoke_all_user_sessions),
        )
        .route(
            "/v1/app-admin/security/revoke-other-admin-sessions",
            post(app_admin_ops::revoke_other_admin_sessions),
        )
        .route(
            "/v1/app-admin/security/test-telegram",
            post(app_admin_ops::test_telegram),
        )
        // Auth
        .route("/v1/auth/password", post(handlers::password_login))
        // M16.x: second step of a 2FA login — trade challenge +
        // 6-digit code for tokens.
        .route(
            "/v1/auth/password/totp",
            post(handlers::password_login_totp),
        )
        // M16.x: self-serve signup. Returns the same TokenResponse
        // shape password_login does so the frontend can stash + go.
        .route("/v1/auth/signup", post(handlers::signup))
        // A mailbox credential alone cannot verify a squatted account: both
        // endpoints require the same authenticated user that owns the token.
        .route(
            "/v1/auth/email-verification/request",
            post(email_verification::request),
        )
        .route(
            "/v1/auth/email-verification/confirm",
            post(email_verification::confirm),
        )
        // M16.x: password-reset request + confirm. The selected
        // transactional-email provider carries reset links;
        // `DEV_RETURN_RESET_TOKEN=true` is a local-only fallback.
        .route(
            "/v1/auth/password-reset/request",
            post(handlers::password_reset_request),
        )
        .route(
            "/v1/auth/password-reset/confirm",
            post(handlers::password_reset_confirm),
        )
        .route("/v1/auth/refresh", post(handlers::refresh))
        // Internal edge-auth target. It remains safe when requested directly:
        // the only response is 204 after the normal bearer extractor succeeds.
        .route("/v1/auth/verify", get(handlers::verify_session))
        // M16+: phone-number login via SMS.ir OTP. Two-step:
        // request-code stashes a 6-digit code in Redis (TTL 120s)
        // and triggers an SMS; verify trades the code for a
        // session JWT (TokenResponse, same shape as password login).
        .route(
            "/v1/auth/phone/request-code",
            post(phone_auth::request_code),
        )
        .route("/v1/auth/phone/verify", post(phone_auth::verify))
        .route("/v1/auth/session", delete(handlers::logout))
        .route("/v1/auth/logout-all", post(handlers::logout_all))
        // M13.22: list + revoke active refresh-token sessions
        .route("/v1/auth/sessions", get(handlers::list_sessions))
        .route("/v1/auth/sessions/{id}", delete(handlers::revoke_session))
        .route(
            "/v1/auth/job-assets/session",
            post(job_assets::mint_user_session),
        )
        .route(
            "/v1/auth/job-assets/claim",
            post(job_assets::claim_unattached_job),
        )
        // Browser WebSockets cannot attach Authorization headers. Exchange the
        // normal API bearer for a 30-second, one-use user-events ticket instead
        // of copying the reusable JWT into the handshake query string.
        .route(
            "/v1/realtime/user-events-ticket",
            post(realtime_tickets::mint_user_events_ticket),
        )
        // M14.7: TOTP 2FA enrollment + verification
        .route("/v1/auth/2fa", get(totp::status).delete(totp::disable))
        .route("/v1/auth/2fa/setup", post(totp::setup))
        .route("/v1/auth/2fa/confirm", post(totp::confirm))
        // M16+: third-party OAuth login (Google + GitHub). The
        // browser hits /start, gets a 302 to the IdP, comes back
        // to /callback with a code, and we mint local
        // access+refresh tokens. Distinct from the /v1/oauth/* tree
        // below — that's for apps using US as the IdP.
        .route("/v1/auth/oauth/{provider}/start", get(oauth_login::start))
        .route(
            "/v1/auth/oauth/{provider}/callback",
            get(oauth_login::callback),
        )
        // M16+: authenticated unlink of a Google/GitHub identity.
        // Companion to /start + /callback above — strips the matching
        // `oauth_identity_links` row but refuses when it would leave the
        // user with no remaining login method (no password set AND
        // last link). 204 on success, 400 on last-method, 404 when
        // the link doesn't exist.
        .route(
            "/v1/me/oauth/{provider}",
            delete(oauth_login::unlink_provider),
        )
        // OAuth 2.1 (RFC-style; PKCE S256 required).
        .route(
            "/v1/oauth/apps",
            get(oauth::list_apps).post(oauth::create_app),
        )
        .route(
            "/v1/oauth/apps/{id}",
            get(oauth::get_app)
                .patch(oauth::update_app)
                .delete(oauth::delete_app),
        )
        .route(
            "/v1/oauth/apps/{id}/regenerate-secret",
            post(oauth::regenerate_secret),
        )
        .route("/v1/oauth/authorize", post(oauth::authorize))
        .route("/v1/oauth/token", post(oauth::token))
        .route("/v1/me/connected-apps", get(oauth::list_connected_apps))
        .route(
            "/v1/me/connected-apps/{id}",
            delete(oauth::revoke_connected_app),
        )
        // M16+: caller's effective feature flags. Frontend bootstraps
        // off this to decide which UI affordances to render so the
        // matrix isn't hard-coded in the bundle.
        .route("/v1/me/feature-flags", get(handlers::get_feature_flags))
        // Caller's own last 50 audit-log entries across every workspace
        // they ever touched. Powers the "My recent activity" rollup on
        // the user's settings/profile page. Distinct from the admin-only
        // per-workspace audit log: this is filtered to the caller's own
        // rows and unioned across workspaces with workspace_name joined.
        .route(
            "/v1/me/recent-activity",
            get(handlers::get_my_recent_activity),
        )
        // Caller's 50 most recent comments across every doc they can
        // still see, with document_name + workspace_id pre-joined.
        // Powers a "recent comments" card on the user's profile /
        // settings page. Soft-deleted docs are filtered server-side;
        // bodies are truncated to 200 chars in the list view.
        .route("/v1/me/comments", get(handlers::get_my_comments))
        .route("/v1/me/stats", get(handlers::get_my_stats))
        // Organizations
        .route(
            "/v1/organizations",
            get(organizations::list_organizations).post(organizations::create_organization),
        )
        .route(
            "/v1/organizations/{id}",
            get(organizations::get_organization)
                .patch(organizations::update_organization)
                .delete(organizations::delete_organization),
        )
        .route(
            "/v1/organizations/{id}/members",
            get(organizations::list_members).post(organizations::add_member),
        )
        .route(
            "/v1/organizations/{id}/members/{user_id}",
            axum::routing::patch(organizations::update_member).delete(organizations::remove_member),
        )
        .route(
            "/v1/organizations/{id}/workspaces",
            post(organizations::attach_workspace),
        )
        .route(
            "/v1/organizations/{id}/workspaces/{ws_id}",
            delete(organizations::detach_workspace),
        )
        // Org-level admin rollup (analog of /v1/workspaces/{id}/admin/*)
        .route(
            "/v1/organizations/{id}/admin/overview",
            get(organizations::admin_overview),
        )
        .route(
            "/v1/organizations/{id}/admin/audit-log",
            get(organizations::admin_audit_log),
        )
        .route(
            "/v1/organizations/{id}/admin/workspaces",
            get(organizations::admin_list_workspaces),
        )
        // M13.23: personal access tokens (metadata-only this round;
        // M14 widens bearer-auth to honor them)
        .route(
            "/v1/auth/tokens",
            get(tokens::list_tokens).post(tokens::create_token),
        )
        .route("/v1/auth/tokens/{id}", delete(tokens::revoke_token))
        .route(
            "/v1/me/community-profile",
            get(crate::community::mine).post(crate::community::claim),
        )
        .route(
            "/v1/community/profiles/{handle}",
            get(crate::community::public_profile),
        )
        .route("/v1/me/email-change", post(crate::email_change::request))
        .route(
            "/v1/me/email-change/confirm",
            post(crate::email_change::confirm),
        )
        // Identity
        .route(
            "/v1/me",
            get(handlers::me)
                .patch(handlers::patch_me)
                .delete(handlers::delete_me),
        )
        // M14.2: avatar upload (multipart → S3 → patch users row)
        .route("/v1/me/avatar", post(handlers::upload_avatar))
        // M16+: logged-in self-serve password change. Distinct from
        // the `/v1/auth/password-reset/*` flow — caller must prove
        // possession of the current password.
        .route("/v1/me/password", post(handlers::change_password))
        // M13.18: resolve email → user id for share-modal invites.
        .route("/v1/users/resolve", post(handlers::resolve_user))
        // Per-user document stars (favorites). Replaces the
        // localStorage-only stars the files page used to keep so
        // starred docs survive across devices/sessions.
        .route("/v1/me/stars", get(stars::list_stars))
        .route(
            "/v1/documents/{id}/star",
            post(stars::add_star).delete(stars::remove_star),
        )
        // Per-user project favorites (heart icon on All Projects).
        .route("/v1/me/project-stars", get(project_stars::list_stars))
        .route(
            "/v1/projects/{id}/star",
            post(project_stars::add_star).delete(project_stars::remove_star),
        )
        // Per-project member roster (project-share modal Invite).
        .route(
            "/v1/projects/{id}/members",
            get(project_members::list_members).post(project_members::add_member),
        )
        .route(
            "/v1/projects/{project_id}/members/{user_id}",
            axum::routing::patch(project_members::update_member_role)
                .delete(project_members::remove_member),
        )
        // M15.x: admin overview (seat counts + billing stub +
        // AI credits summary) powering the admin Dashboard +
        // Billing panels. Live counts from workspace_members.
        .route("/v1/workspaces/{id}/admin/overview", get(admin::overview))
        // M15.x: admin Content → Unassigned drafts. Lists ex-members
        // whose draft docs still live in the workspace.
        .route(
            "/v1/workspaces/{id}/admin/unassigned-drafts",
            get(admin::list_unassigned_drafts),
        )
        // M15.x: admin Billing → Invoice history. Self-backfills
        // monthly zero-amount rows from workspace.created_at on
        // first call, then returns the list.
        .route(
            "/v1/workspaces/{id}/admin/invoices",
            get(admin::list_invoices),
        )
        // M15.x: admin npm registry. Empty list until the first
        // publish (no publish-flow yet).
        .route(
            "/v1/workspaces/{id}/admin/npm-packages",
            get(admin::list_npm_packages),
        )
        // M15.x: admin Content → Connected projects. Every live
        // project in the workspace with doc count + last activity.
        .route(
            "/v1/workspaces/{id}/admin/connected-projects",
            get(admin::list_connected_projects),
        )
        // Workspaces
        .route("/v1/workspaces", post(workspaces::create_workspace))
        .route("/v1/workspaces", get(workspaces::list_workspaces))
        .route("/v1/workspaces/{id}", get(workspaces::get_workspace))
        .route("/v1/workspaces/{id}", patch(workspaces::update_workspace))
        .route("/v1/workspaces/{id}", delete(workspaces::delete_workspace))
        // Dev-only plan-tier override. Gated by
        // `DEV_ALLOW_PLAN_OVERRIDE=true`; lets the upgrade-flow UI
        // + admin-overview reactions be tested until real Stripe
        // billing lands. Admin-only.
        .route("/v1/workspaces/{id}/plan", patch(workspaces::override_plan))
        .route("/v1/workspaces/{id}/logo", post(workspaces::upload_logo))
        // Owner-only handoff of the workspace `owner` role to an
        // existing member. Demotes the current owner to `admin` in
        // the same transaction so the workspace always has exactly
        // one owner row.
        .route(
            "/v1/workspaces/{id}/transfer-owner",
            post(workspaces::transfer_owner),
        )
        // Admin-only JSON dump of workspace settings, members,
        // projects, and document metadata for backup +
        // data-portability. Frontend triggers download manually.
        .route(
            "/v1/workspaces/{id}/export",
            post(workspaces::export_workspace),
        )
        // Owner-only fast path to spin up a sibling workspace from an
        // existing one. Copies the project list and (optionally) the
        // member roster, but NEVER copies documents. The new
        // workspace always lands on the `free` plan regardless of
        // the source's plan.
        .route(
            "/v1/workspaces/{id}/clone",
            post(workspaces::clone_workspace),
        )
        // Reconstruct a workspace from a `figma-cli backup-dump` JSON
        // blob. Any signed-in user can call it; they become owner of
        // the new (free-plan) workspace. Restores members + projects
        // + document METADATA only — bytes/snapshots must be re-
        // imported by hand. Mirrors `validate-backup`'s structural
        // checks so a broken dump fails fast with a 400.
        .route(
            "/v1/workspaces/restore",
            post(workspaces::restore_workspace),
        )
        // Self-service: current user voluntarily leaves a workspace.
        // Owner must transfer ownership first (400); non-members get
        // 404. Distinct from the admin-removes-member path below.
        .route(
            "/v1/workspaces/{id}/membership",
            delete(workspaces::leave_workspace),
        )
        // Members
        .route(
            "/v1/workspaces/{id}/members",
            get(members::list_members).post(members::add_member),
        )
        // M14.4: email-first invite for the admin UI
        .route("/v1/workspaces/{id}/invite", post(members::invite_member))
        // M14.x: bulk invite — admins paste an email list + role and
        // the server categorizes each row (added / already_members /
        // pending_invites / skipped) in a single round-trip.
        .route(
            "/v1/workspaces/{id}/invite-bulk",
            post(members::invite_bulk),
        )
        // M14.x: pending invites (unregistered-email flow). List
        // and cancel live here; preview + accept use the
        // public-token routes below.
        .route("/v1/workspaces/{id}/invites", get(invites::list_pending))
        .route(
            "/v1/workspaces/{id}/invites/{invite_id}",
            delete(invites::cancel_pending),
        )
        // M14.x: generic per-workspace invite links. The admin People
        // panel's "Invite by link" tab + the "Reset / Turn off" gear
        // menu drive these. Token preview + accept reuse the
        // `/v1/invites/inspect|accept` routes below — `accept` falls back to
        // `workspace_invite_links` when no `workspace_invites` row
        // matches the token hash.
        .route(
            "/v1/workspaces/{id}/invite-links",
            get(invites::list_invite_links)
                .post(invites::create_invite_link)
                .patch(invites::set_invite_links_enabled),
        )
        .route(
            "/v1/workspaces/{id}/invite-links/{link_id}",
            delete(invites::delete_invite_link),
        )
        // Invite bearer material is body-only. Deliberately do not register
        // legacy `{token}` path routes: edge and request logs must never see it.
        .route("/v1/invites/inspect", post(invites::preview))
        .route("/v1/invites/accept", post(invites::accept))
        .route(
            "/v1/workspaces/{id}/members/{user_id}",
            patch(members::update_member)
                .delete(members::remove_member)
                .get(members::get_member),
        )
        .route(
            "/v1/workspaces/{id}/members/bulk-role",
            post(members::bulk_update_member_roles),
        )
        // M16.x: seat upgrade requests. Members submit a request via
        // POST; admins list pending via GET (their dashboard
        // "Seat requests" panel calls this) and decide via PATCH.
        .route(
            "/v1/workspaces/{id}/seat-requests",
            get(seat_requests::list).post(seat_requests::submit),
        )
        .route(
            "/v1/workspaces/{id}/seat-requests/{request_id}",
            patch(seat_requests::decide),
        )
        // Groups: admin-only workspace-scoped bundles of members
        // that can be granted document access in one shot. CRUD on
        // the group, plus add/remove of memberships. The
        // doc-side grant + revoke endpoints live next to the
        // document share routes below.
        .route(
            "/v1/workspaces/{id}/groups",
            post(groups::create_group).get(groups::list_groups),
        )
        .route(
            "/v1/workspaces/{id}/groups/{group_id}",
            get(groups::get_group)
                .patch(groups::update_group)
                .delete(groups::delete_group),
        )
        .route(
            "/v1/workspaces/{id}/groups/{group_id}/members",
            post(groups::add_group_members),
        )
        .route(
            "/v1/workspaces/{id}/groups/{group_id}/members/{user_id}",
            delete(groups::remove_group_member),
        )
        // Projects
        .route(
            "/v1/workspaces/{id}/projects",
            post(projects::create_project).get(projects::list_projects),
        )
        .route(
            "/v1/projects/{id}",
            patch(projects::update_project).delete(projects::delete_project),
        )
        .route("/v1/projects/{id}/restore", post(projects::restore_project))
        // Documents
        .route(
            "/v1/documents",
            post(documents::create_document).get(documents::list_documents),
        )
        // Document import (M13): converter pipes manifest URL here,
        // creates a doc with that URL stamped so the viewer can
        // bootstrap from it.
        .route("/v1/documents/import", post(documents::import_document))
        .route(
            "/v1/documents/{id}",
            get(documents::get_document)
                .patch(documents::update_document)
                .delete(documents::delete_document),
        )
        .route(
            "/v1/documents/{id}/viewed",
            post(documents::mark_document_viewed),
        )
        // M13.9: flip a soft-deleted row back to live. Owner-only.
        .route(
            "/v1/documents/{id}/restore",
            post(documents::restore_document),
        )
        // Version history. GET lists grouped document checkpoints; POST adds
        // a server-owned named checkpoint. `/preview` returns every page's
        // zstd-wrapped update for read-only reconstruction; `/restore`
        // appends paired before/after checkpoints. Viewer+ for list/preview,
        // editor+ for named-version metadata and restore.
        .route(
            "/v1/documents/{id}/versions",
            get(documents::list_document_versions).post(documents::create_named_version),
        )
        .route(
            "/v1/documents/{id}/versions/{snapshot_seq}",
            patch(documents::update_named_version),
        )
        .route(
            "/v1/documents/{id}/versions/{snapshot_seq}/preview",
            get(documents::preview_document_version),
        )
        .route(
            "/v1/documents/{id}/versions/{snapshot_seq}/restore",
            post(documents::restore_document_version),
        )
        // First-class premium branch workflow. Branches are server-owned
        // document replicas with a durable three-way base, review state,
        // all-change update/merge operations, and recoverable conflicts.
        .route(
            "/v1/documents/{id}/branches",
            get(branches::list_branches).post(branches::create_branch),
        )
        .route(
            "/v1/branches/{id}",
            get(branches::get_branch).patch(branches::update_branch),
        )
        .route("/v1/branches/{id}/archive", post(branches::archive_branch))
        .route("/v1/branches/{id}/restore", post(branches::restore_branch))
        .route("/v1/branches/{id}/review", get(branches::review_branch))
        .route("/v1/branches/{id}/reviews", post(branches::request_review))
        .route(
            "/v1/branches/{id}/reviews/respond",
            post(branches::respond_review),
        )
        .route(
            "/v1/branches/{id}/update-from-main",
            post(branches::update_from_main),
        )
        .route("/v1/branches/{id}/merge", post(branches::merge_branch))
        .route("/v1/branches/{id}/conflicts", get(branches::list_conflicts))
        // M13.16: copy a document row (shares manifest + thumbnail
        // until the CRDT edit path forks them). Viewer+ on source,
        // editor+ on the destination workspace.
        .route(
            "/v1/documents/{id}/duplicate",
            post(documents::duplicate_document),
        )
        // Fork: sibling of /duplicate, but records the lineage via
        // `forked_from_document_id` and allows landing in a DIFFERENT
        // workspace/project. Viewer+ on source, editor+ on the target
        // workspace. The latest snapshot row is carried over by
        // metadata only (content-addressed s3_key reuse).
        .route("/v1/documents/{id}/fork", post(documents::fork_document))
        // Transfer: cross-workspace MOVE (vs. /fork's copy). Admin+
        // on BOTH source and target workspaces. Per-user and per-group
        // doc ACLs are cleared in the same tx because the new
        // workspace's member pool may differ — stale grants would
        // either dangle or leak access.
        .route(
            "/v1/documents/{id}/transfer",
            post(documents::transfer_document),
        )
        // M14.3: backfill thumbnail_url from the manifest for docs
        // imported before M13.15.
        .route(
            "/v1/documents/{id}/refresh-thumbnail",
            post(documents::refresh_thumbnail),
        )
        // M15.x: content-addressed image asset upload bound to a doc.
        // Editor+ on the doc's workspace. Backs the viewer paste-image
        // handler (frontend wire-up lands separately).
        .route("/v1/documents/{id}/assets", post(documents::upload_asset))
        // Viewer+ batch resolver for canonical private asset URLs stored in
        // Yjs. Returns short-lived browser URLs without putting signatures
        // into shared document state.
        .route(
            "/v1/documents/{id}/assets/resolve",
            post(documents::resolve_asset_urls),
        )
        // M13.14: bulk-empty trashed documents the caller owns in a
        // given workspace. Editor+ on the workspace + owner of each
        // row.
        .route(
            "/v1/workspaces/{id}/trash/empty",
            post(documents::empty_workspace_trash),
        )
        // Document share / ACL
        .route(
            "/v1/documents/{id}/share",
            get(share::list_share).post(share::upsert_share),
        )
        .route(
            "/v1/documents/{id}/edit-requests",
            get(document_edit_requests::list).post(document_edit_requests::submit),
        )
        .route(
            "/v1/documents/{id}/edit-requests/mine",
            get(document_edit_requests::mine),
        )
        .route(
            "/v1/documents/{id}/edit-requests/{request_id}",
            patch(document_edit_requests::decide),
        )
        // M16+: bulk grant — up to 50 (principal, role) pairs in
        // one tx so the share modal can invite a batch without N
        // round-trips through the single-share endpoint.
        .route(
            "/v1/documents/{id}/share/bulk",
            post(share::bulk_grant_share),
        )
        // Group-based document ACL. Companion to the per-user
        // `/share` endpoints above — grants/revokes a workspace
        // group access to a doc with role limited to viewer or
        // editor. Editor+ on the doc.
        .route(
            "/v1/documents/{id}/share/groups",
            post(groups::grant_group_access),
        )
        .route(
            "/v1/documents/{id}/share/groups/{group_id}",
            delete(groups::revoke_group_access),
        )
        // M14.5: comments + @mentions
        .route(
            "/v1/documents/{id}/comments",
            get(comments::list_comments).post(comments::create_comment),
        )
        .route(
            "/v1/comments/{id}",
            axum::routing::patch(comments::update_comment)
                .delete(comments::delete_comment)
                .get(comments::get_comment),
        )
        // M0+: per-comment edit history. Returns the chronological
        // list of body snapshots captured in `comment_revisions`
        // each time PATCH /v1/comments/{id} overwrote `body`. Same
        // access floor as the read endpoint (viewer+ on the owning
        // document).
        .route(
            "/v1/comments/{id}/history",
            get(comments::get_comment_history),
        )
        .route(
            "/v1/comments/{id}/read",
            post(comments::mark_comment_read).delete(comments::mark_comment_unread),
        )
        .route(
            "/v1/documents/{id}/comments/read",
            post(comments::mark_all_comments_read),
        )
        // M14.5+: emoji reactions on comments. POST adds (idempotent
        // via composite PK + ON CONFLICT DO NOTHING); the parametric
        // DELETE removes only the caller's row for that emoji. The
        // `{emoji}` segment is URL-encoded by the client and decoded
        // by axum's Path extractor.
        .route("/v1/comments/{id}/reactions", post(comments::add_reaction))
        .route(
            "/v1/comments/{id}/reactions/{emoji}",
            delete(comments::remove_reaction),
        )
        .route(
            "/v1/documents/{id}/share/{principal_id}",
            delete(share::delete_share),
        )
        // M16+: public share-link tokens. Owner/editor mints/lists/
        // revokes anonymous-access tokens for a doc; the public
        // routes below (no auth) trade a token for a doc preview
        // or a short-lived session JWT.
        .route(
            "/v1/documents/{id}/share-tokens",
            post(share::create_share_token).get(share::list_share_tokens),
        )
        .route(
            "/v1/documents/{id}/share-tokens/{token_id}",
            delete(share::delete_share_token),
        )
        // Public anonymous viewer surface. No `AuthClaims` extractor:
        // the handler validates and hashes the JSON-body token before lookup.
        // Public link bearers must never appear in the URI. Fixed-path JSON
        // exchanges keep them out of edge and application request logs.
        .route("/v1/share/inspect", post(share::share_preview))
        .route("/v1/share/session", post(share::share_session))
        // Realtime session minting (M4)
        .route(
            "/v1/documents/{id}/session",
            post(documents::create_realtime_session),
        )
        // Realtime viewers list (M5 — reads presence mirror from Redis)
        .route("/v1/documents/{id}/viewers", get(documents::list_viewers))
        // Notifications (M13.17)
        .route("/v1/notifications", get(notifications::list_notifications))
        .route(
            "/v1/notifications/read-all",
            post(notifications::mark_all_read),
        )
        .route(
            "/v1/notifications/unread-count",
            get(notifications::unread_count),
        )
        .route(
            "/v1/notifications/{id}/read",
            post(notifications::mark_read),
        )
        .route(
            "/v1/notifications/{id}/unread",
            post(notifications::mark_unread),
        )
        .route(
            "/v1/notifications/read",
            delete(notifications::delete_read_notifications),
        )
        // M16+: bulk mark-as-read for the bell popover multi-select.
        // Up to 200 ids per call; flips unread → read in one tx.
        .route(
            "/v1/notifications/bulk-read",
            post(notifications::bulk_mark_read),
        )
        // Per-user notification preferences (key→bool toggles)
        .route(
            "/v1/me/notification-prefs",
            get(notification_prefs::get_prefs).patch(notification_prefs::patch_prefs),
        )
        // Per-user UI-state preferences (JSONB blob; frontend
        // owns the schema). Phase 2 of the persistence pass.
        .route(
            "/v1/me/ui-preferences",
            get(ui_prefs::get_prefs).patch(ui_prefs::patch_prefs),
        )
        // Background jobs (M7.3)
        .route("/v1/documents/{id}/jobs", post(jobs::enqueue_job))
        .route("/v1/jobs/{id}", get(jobs::get_job))
        // M14.x: bulk reorder for the files-grid drag-and-drop.
        // Updates sort_order on every doc in a single tx; editor+
        // on each owning workspace. 204 on success.
        .route("/v1/documents/reorder", post(documents::reorder_documents))
        // M14.x: bulk multi-select operations for the files page.
        // Trash / restore / move up to 200 docs per call; each
        // handler enforces Editor+ on every distinct owning
        // workspace and runs the mutation in a single transaction.
        .route(
            "/v1/documents/bulk-trash",
            post(documents::bulk_trash_documents),
        )
        .route(
            "/v1/documents/bulk-restore",
            post(documents::bulk_restore_documents),
        )
        .route(
            "/v1/documents/bulk-move",
            post(documents::bulk_move_documents),
        )
        .route(
            "/v1/documents/bulk-purge",
            post(documents::bulk_purge_documents),
        )
        // Admin: persistent workspace audit log. Powers the admin
        // Activity panel; admin-only, last 200 entries, optional
        // `?action=` / `?actor=` filters.
        .route(
            "/v1/workspaces/{id}/admin/audit-log",
            get(audit::get_audit_log),
        )
        // Admin: single-shot Dashboard bundle — overview + metrics +
        // activity-stats + plan-limits merged into one response so
        // the cold-load goes from 4 round-trips down to 1. Fans the
        // sub-queries out with `tokio::try_join!` server-side so
        // wall-clock is bounded by the slowest, not their sum.
        // Admin-only.
        .route("/v1/workspaces/{id}/admin/dashboard", get(admin::dashboard))
        // Admin: quick presence stat — total members + how many were
        // seen in the last 60s / 24h / 7d. Admin-only.
        .route(
            "/v1/workspaces/{id}/admin/presence",
            get(admin::presence_summary),
        )
        // Admin: usage stats for the admin Dashboard — document /
        // draft / trash counts, project + member + comment counts,
        // storage footprint, and the top 5 contributors. Admin-only.
        .route("/v1/workspaces/{id}/admin/metrics", get(admin::get_metrics))
        // Admin: 7-day rolling activity counts (docs created, members
        // added, comments posted) for the admin Dashboard chart.
        // Always returns exactly 7 buckets, oldest first, including
        // today; zero-activity days surface as explicit zeros. Admin-only.
        .route(
            "/v1/workspaces/{id}/admin/activity-stats",
            get(admin::get_activity_stats),
        )
        // Admin: plan tier caps + live consumption (members / projects /
        // docs) so the admin UI can render "free plan: 10 members / 3
        // projects / 5 docs each" badges. Admin-only.
        .route(
            "/v1/workspaces/{id}/admin/plan-limits",
            get(admin::get_plan_limits),
        )
        // Admin (dev-only): wipe every `rl.*` key in Redis so the rate
        // limiter (tasks 249 + 261) can be exercised end-to-end without
        // waiting for the per-IP / per-user bucket window to roll over.
        // System-scoped — no `{workspace_id}` in the path. Gated by the
        // same `DEV_ALLOW_PLAN_OVERRIDE=true` env flag as the plan
        // override, so production deployments cannot reach it.
        .route("/v1/admin/rate-limits", delete(admin::reset_rate_limits))
        // M0+: document tags. Editor+ to attach/detach; viewer+ on
        // the workspace to list aggregates. INSERT ON CONFLICT
        // makes the POST idempotent; DELETE is best-effort and 204s
        // even when the tag was already absent so the frontend can
        // fire-and-forget a toggle.
        .route("/v1/documents/{id}/tags", post(documents::add_document_tag))
        .route(
            "/v1/documents/{id}/tags/{tag}",
            delete(documents::delete_document_tag),
        )
        .route(
            "/v1/workspaces/{id}/tags",
            get(documents::list_workspace_tags),
        )
        // M0+: Stripe billing. `/checkout` mints a Stripe-hosted
        // session URL the admin Billing page redirects to;
        // `/webhook` is unauthenticated and Stripe-signature-
        // verified, so Stripe can drive the workspace plan field
        // from subscription lifecycle events. Both endpoints
        // degrade to 503 "Stripe not configured" when the matching
        // env vars are unset, so local dev deployments don't crash.
        .route(
            "/v1/billing/checkout",
            post(billing::create_checkout_session),
        )
        .route("/v1/billing/webhook", post(billing::webhook))
        .route(
            "/v1/billing/customer-portal",
            post(billing::create_portal_session),
        )
        // M0+: workspace-scoped third-party plugin registry. List is
        // viewer+ (anyone in the workspace can see what's installed);
        // install / patch / uninstall are admin-only. The plugin host
        // app at `/plugins/` actually loads + sandboxes the code; these
        // routes are just bookkeeping.
        .route(
            "/v1/workspaces/{id}/plugins",
            get(plugins::list_plugins).post(plugins::install_plugin),
        )
        .route(
            "/v1/workspaces/{id}/plugins/{plugin_id}",
            patch(plugins::update_plugin).delete(plugins::uninstall_plugin),
        )
        // M0+: outbound webhooks. Admin-only CRUD over
        // `workspace_webhooks`. POST mints + returns the HMAC signing
        // secret exactly once; GET/PATCH responses redact it so
        // rotating means delete + recreate. The firing-side realtime worker
        // consumes audit::record events and POSTs HMAC-SHA256-signed bodies to
        // each enabled subscriber whose `events` filter matches.
        .route(
            "/v1/workspaces/{id}/webhooks",
            get(webhooks::list_webhooks).post(webhooks::create_webhook),
        )
        .route(
            "/v1/workspaces/{id}/webhooks/{webhook_id}",
            patch(webhooks::update_webhook).delete(webhooks::delete_webhook),
        )
        // M0+ task 340: one-shot "Send test" button surface. Fires a
        // signed `webhook.test` POST so admins can confirm their
        // receiver is wired up before waiting for a real audit event.
        // Lives on its own route so the 5s blocking POST doesn't sit
        // on the same handler as the cheap PATCH/DELETE bookkeeping.
        .route(
            "/v1/workspaces/{id}/webhooks/{webhook_id}/test",
            post(webhooks::test_webhook),
        )
        .with_state(state)
        // Track HTTP request count + latency by (method, matched
        // path, status) so /metrics shows a stable label set even
        // for routes like /v1/documents/{id}.
        .layer(middleware::from_fn(obs_metrics::track_http))
        // Stamp every request with an `X-Request-Id` (echoed from
        // the inbound header or freshly minted as a UUIDv7) and
        // carry it through a `tracing` span so every log line emitted
        // downstream is correlatable. Sits after `track_http` so
        // metrics labels are computed before any request-id work, and
        // before `TraceLayer` so the id is in scope for the request
        // logs that layer emits.
        .layer(middleware::from_fn(crate::middleware::request_id))
        // CORS sits outside the metrics middleware so preflight
        // (OPTIONS) responses aren't counted as authenticated
        // traffic. Built once at router-assembly time from env.
        .layer(cors_layer())
        .layer(TraceLayer::new_for_http())
}
