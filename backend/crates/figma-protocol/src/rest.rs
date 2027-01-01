//! REST DTOs.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

// --- Health ----------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HealthResponse {
    pub status: &'static str,
    pub service: &'static str,
}

// --- /v1/auth --------------------------------------------------------------

// --- 2FA TOTP (M14.7) ------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TotpSetupResponse {
    /// Base32 secret. Show in the UI (manual entry) AND embed in
    /// the otpauth URI for QR. Returned once on setup; never
    /// returned again — the enrolling client must save it now.
    pub secret: String,
    /// `otpauth://totp/...` URI for QR codes.
    pub uri: String,
    /// Base64-encoded PNG of the QR (caller can `<img src="data:...">`).
    /// Optional — `uri` alone is enough to render a QR client-side.
    pub qr_png_base64: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TotpConfirmRequest {
    pub code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TotpStatusResponse {
    pub enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enabled_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PasswordLoginRequest {
    pub email: String,
    pub password: String,
    /// M14.7: when the user has 2FA enabled, the first attempt
    /// (without `totp`) returns `totp_required` and the client
    /// retries with the 6-digit code filled in.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub totp: Option<String>,
}

/// Response from `POST /v1/auth/password`. Most logins return the
/// `Tokens` variant directly (same shape as the legacy
/// `TokenResponse`). When the user has 2FA enrolled and the
/// request didn't already carry a valid TOTP code, we instead
/// return `TotpRequired` carrying a short-lived challenge token
/// the client trades for tokens via
/// `POST /v1/auth/password/totp`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum LoginResponse {
    TotpRequired(TotpChallengeResponse),
    Tokens(TokenResponse),
}

/// Body of `POST /v1/auth/password/totp` — completes a login that
/// returned `LoginResponse::TotpRequired`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TotpChallengeRequest {
    pub challenge_token: String,
    pub totp_code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TotpChallengeResponse {
    /// Always `true` — present so the JSON shape is structurally
    /// distinct from `TokenResponse` (untagged enum disambiguation).
    pub totp_required: bool,
    /// Opaque UUID the client posts back to
    /// `/v1/auth/password/totp`. Expires in 5 minutes (server-side
    /// Redis TTL).
    pub challenge_token: String,
}

/// Body of `POST /v1/auth/signup`. M16.x: self-serve registration.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SignupRequest {
    pub email: String,
    pub password: String,
    pub display_name: String,
}

/// Body of `POST /v1/auth/phone/request-code`. The phone is the
/// raw operator-input string — Iranian local (`09…`), national
/// (`9…`), full (`+989…`/`989…`/`00989…`) — and Persian/Arabic
/// digits are accepted. Server normalizes + canonicalizes.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PhoneRequestCodeRequest {
    pub phone: String,
}

/// Response of `POST /v1/auth/phone/request-code`. `challenge_token`
/// is the opaque handle the client returns on `/verify`.
/// `resend_after` is the cooldown before the client may request
/// another code for the same phone. `dev_code` is ONLY populated
/// when `DEV_RETURN_PHONE_OTP=true` on the server — never set in
/// production deployments. The frontend surfaces it as a hint so
/// local devs don't need a working SMS line.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PhoneRequestCodeResponse {
    pub challenge_token: String,
    pub expires_in: i64,
    pub resend_after: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dev_code: Option<String>,
}

/// Body of `POST /v1/auth/phone/verify`. Returns the standard
/// `TokenResponse` on success — same shape as password login —
/// so the frontend's existing token-stash path works unchanged.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PhoneVerifyRequest {
    pub challenge_token: String,
    pub code: String,
}

/// Body of `POST /v1/auth/password-reset/request`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PasswordResetRequest {
    pub email: String,
}

/// Response from `POST /v1/auth/password-reset/request`.
///
/// Existing and unknown accounts receive the same empty response by default.
/// Isolated local tests can opt in to receiving the token without an email
/// provider by setting `DEV_RETURN_RESET_TOKEN=true`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PasswordResetRequestResponse {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dev_token: Option<String>,
}

/// Body of `POST /v1/auth/password-reset/confirm`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PasswordResetConfirmRequest {
    pub token: String,
    pub new_password: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TokenResponse {
    pub access_token: String,
    pub token_type: String,
    pub expires_in: i64,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub refresh_token: String,
}

impl TokenResponse {
    pub fn bearer(access_token: String, expires_in_secs: i64, refresh_token: String) -> Self {
        Self {
            access_token,
            token_type: "Bearer".to_string(),
            expires_in: expires_in_secs,
            refresh_token,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RefreshRequest {
    #[serde(default)]
    pub refresh_token: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LogoutRequest {
    #[serde(default)]
    pub refresh_token: Option<String>,
}

// --- /v1/organizations (M14.x) --------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateOrganizationRequest {
    pub name: String,
    pub slug: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UpdateOrganizationRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub slug: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrganizationResponse {
    pub id: Uuid,
    pub name: String,
    pub slug: String,
    pub owner_user_id: Uuid,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Caller's role on this org, if any.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub your_role: Option<String>,
    /// Number of workspaces currently tagged with this org.
    pub workspace_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrganizationsListResponse {
    pub organizations: Vec<OrganizationResponse>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddOrgMemberRequest {
    pub email: String,
    /// `"owner" | "admin" | "member"`
    pub role: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateOrgMemberRequest {
    pub role: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrgMemberResponse {
    pub organization_id: Uuid,
    pub user_id: Uuid,
    pub display_name: String,
    pub email: String,
    pub role: String,
    pub added_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrgMembersListResponse {
    pub members: Vec<OrgMemberResponse>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AttachWorkspaceRequest {
    pub workspace_id: Uuid,
}

// --- /v1/oauth/* (OAuth 2.1 + PKCE) ----------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateOAuthAppRequest {
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub homepage_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub logo_url: Option<String>,
    pub redirect_uris: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UpdateOAuthAppRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub homepage_url: Option<String>,
    #[serde(default)]
    pub logo_url: Option<String>,
    #[serde(default)]
    pub redirect_uris: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthAppResponse {
    pub id: Uuid,
    pub client_id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub homepage_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub logo_url: Option<String>,
    pub redirect_uris: Vec<String>,
    pub owner_user_id: Uuid,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthAppWithSecretResponse {
    #[serde(flatten)]
    pub app: OAuthAppResponse,
    /// Plain-text client secret. Returned once on create + on
    /// regenerate; never returned again. Client must persist it.
    pub client_secret: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthAppsListResponse {
    pub apps: Vec<OAuthAppResponse>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthAuthorizeRequest {
    pub client_id: String,
    pub redirect_uri: String,
    #[serde(default)]
    pub scopes: Vec<String>,
    pub code_challenge: String,
    /// Only "S256" is accepted.
    pub code_challenge_method: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthAuthorizeResponse {
    /// Full URL the SPA should navigate to — the app's
    /// `redirect_uri` with `?code=…&state=…` appended.
    pub redirect_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthTokenRequest {
    /// MUST be `"authorization_code"`.
    pub grant_type: String,
    pub code: String,
    pub code_verifier: String,
    pub client_id: String,
    pub redirect_uri: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthTokenResponse {
    pub access_token: String,
    pub token_type: String,
    pub expires_in: i64,
    pub scopes: Vec<String>,
}

/// Per-user view of an OAuth grant — what the Connected Apps
/// section in the profile modal renders.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectedAppResponse {
    pub authorization_id: Uuid,
    pub app_id: Uuid,
    pub app_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app_homepage_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app_logo_url: Option<String>,
    pub scopes: Vec<String>,
    pub created_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_used_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectedAppsListResponse {
    pub connected: Vec<ConnectedAppResponse>,
}

// --- /v1/auth/tokens (M13.23) ---------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateTokenRequest {
    pub name: String,
    /// Optional UTC expiry. `None` = never expires.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<DateTime<Utc>>,
    /// M16+: scoped PATs. Each entry must match
    /// `(docs|members|workspace|comments|share|admin):(read|write|admin)`
    /// (or the wildcard `*`). When the field is absent / null, the
    /// API substitutes the three baseline scopes
    /// (`docs:read`, `docs:write`, `members:read`) so older clients
    /// keep working without changes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scopes: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateTokenResponse {
    pub id: Uuid,
    pub name: String,
    /// Plain-text secret. Returned once on create; never stored
    /// or returned by GET. Client must persist it.
    pub secret: String,
    pub token_prefix: String,
    pub created_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<DateTime<Utc>>,
    /// Scopes attached to the newly-minted token. Echoed back so
    /// callers that posted `scopes: null` (or omitted the field)
    /// don't have to re-derive the resolved defaults.
    #[serde(default)]
    pub scopes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TokenEntryResponse {
    pub id: Uuid,
    pub name: String,
    pub token_prefix: String,
    pub created_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_used_at: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<DateTime<Utc>>,
    /// Scopes attached to this token. Always emitted on the wire so
    /// the settings UI can render scope chips next to each row.
    /// Defaults to an empty Vec when (de)serialising payloads from a
    /// pre-M16 server.
    #[serde(default)]
    pub scopes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TokensListResponse {
    pub tokens: Vec<TokenEntryResponse>,
}

// --- /v1/auth/sessions (M13.22) --------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionEntryResponse {
    pub id: Uuid,
    pub created_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user_agent: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_seen_ip: Option<String>,
    /// True when this row matches the session the caller is using
    /// right now (i.e. JWT `sid` claim). The client decorates this
    /// row as "This device" and removes the revoke button.
    pub is_current: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionsListResponse {
    pub sessions: Vec<SessionEntryResponse>,
}

// --- /v1/me ----------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeResponse {
    pub id: Uuid,
    pub email: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub created_at: DateTime<Utc>,
    /// M13.21: free-form role tag surfaced in the profile modal.
    /// Stored as `""` when the user hasn't set one.
    #[serde(default)]
    pub role: String,
    /// M13.21: BCP-47-ish language code (e.g. "en", "fa", "fr").
    /// Defaults to "en" at insert time.
    #[serde(default)]
    pub language: String,
    /// M13.21: opaque per-user UI preferences blob (toggles +
    /// notification preferences + 2FA toggle, etc.). Client owns
    /// the schema; backend treats it as JSON.
    #[serde(default)]
    pub settings: serde_json::Value,
    /// M15.x: explicit UI-theme override stored server-side so a
    /// fresh login on another device honors it. None = no override
    /// (client falls back to system + localStorage).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub theme: Option<String>,
    /// M16+ (oauth_unlink_v1): third-party OAuth providers currently
    /// linked to this user's account (e.g. `["google"]`,
    /// `["google", "github"]`). Populated from
    /// `oauth_identity_links.provider`. Empty when the user only
    /// authenticates via password. Drives the Settings → Connected
    /// Accounts UI: each entry can be unlinked via
    /// `DELETE /v1/me/oauth/{provider}` as long as it isn't the
    /// caller's *last* login method (handler rejects the unlink with
    /// 400 when the user has no password set AND this is their only
    /// remaining link).
    ///
    /// Additive — legacy clients ignore the field, and the
    /// `#[serde(default)]` keeps deserialization of older payloads
    /// (e.g. cached JSON) lossless.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub linked_oauth_providers: Vec<String>,
}

/// Body of `PATCH /v1/me`. All fields optional — only the keys
/// present in the JSON body are updated. `avatar_url` is the
/// tri-state pattern (absent / null / value); a present-null clears
/// the column, a present-string sets it.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PatchMeRequest {
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "deserialize_optional_string_double"
    )]
    pub avatar_url: Option<Option<String>>,
    /// M13.21: role tag (free-form short string). `Some("")`
    /// clears the role; absent leaves it unchanged.
    #[serde(default)]
    pub role: Option<String>,
    /// M13.21: language code; absent leaves unchanged.
    #[serde(default)]
    pub language: Option<String>,
    /// M13.21: full settings blob replacement. Absent leaves
    /// unchanged. Client computes the merged object and posts
    /// the result so we don't need a partial-merge protocol.
    #[serde(default)]
    pub settings: Option<serde_json::Value>,
    /// M15.x: tri-state theme override. `Some(Some("dark"))`
    /// sets, `Some(None)` clears, absent leaves unchanged.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "deserialize_optional_string_double"
    )]
    pub theme: Option<Option<String>>,
}

// --- /v1/app-admin (product-owner admin) ----------------------------------
//
// These DTOs are for the product owner's global admin panel. They are
// intentionally not workspace-scoped and not authenticated by normal
// `figma.auth` user sessions.

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminLoginRequest {
    pub username: String,
    pub email: String,
    pub password_short: String,
    pub password_long: String,
    pub password_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminLoginChallengeResponse {
    pub two_factor_required: bool,
    pub challenge_token: String,
    pub expires_in: i64,
    pub delivery: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminTelegramVerifyRequest {
    pub challenge_token: String,
    pub code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminLoginResponse {
    pub access_token: String,
    pub token_type: String,
    pub expires_in: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminSessionResponse {
    pub ok: bool,
    pub total_users: i64,
    pub active_users: i64,
    pub disabled_users: i64,
    pub online_24h_users: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminOverviewStats {
    pub total_users: i64,
    pub active_users: i64,
    pub disabled_users: i64,
    pub online_24h_users: i64,
    pub total_organizations: i64,
    pub active_organizations: i64,
    pub deleted_organizations: i64,
    pub total_workspaces: i64,
    pub active_workspaces: i64,
    pub deleted_workspaces: i64,
    pub total_projects: i64,
    pub active_projects: i64,
    pub archived_projects: i64,
    pub deleted_projects: i64,
    pub total_documents: i64,
    pub live_documents: i64,
    pub trashed_documents: i64,
    pub design_documents: i64,
    pub board_documents: i64,
    pub total_jobs: i64,
    pub in_progress_jobs: i64,
    pub completed_jobs: i64,
    pub failed_jobs: i64,
    pub failed_jobs_24h: i64,
    pub pending_workspace_invites: i64,
    pub pending_seat_requests: i64,
    pub expired_access_requests: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminSecuritySummary {
    pub active_user_sessions: i64,
    pub active_admin_sessions: i64,
    pub rate_limit_keys: i64,
    pub users_with_totp: i64,
    pub users_with_verified_phone: i64,
    pub telegram_configured: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub telegram_chat_id_masked: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminAuditEntry {
    pub id: Uuid,
    pub actor_label: String,
    pub action: String,
    pub target_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default)]
    pub metadata: serde_json::Value,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminOverviewResponse {
    pub ok: bool,
    pub generated_at: DateTime<Utc>,
    pub stats: AppAdminOverviewStats,
    pub security: AppAdminSecuritySummary,
    pub recent_activity: Vec<AppAdminAuditEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminUserResponse {
    pub id: Uuid,
    pub email: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub created_at: DateTime<Utc>,
    #[serde(default)]
    pub role: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_seen_at: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disabled_at: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disabled_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phone_e164: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phone_verified_at: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub totp_enabled_at: Option<DateTime<Utc>>,
    pub workspace_count: i64,
    pub document_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminUsersResponse {
    pub users: Vec<AppAdminUserResponse>,
    pub total: i64,
    pub limit: i64,
    pub offset: i64,
    pub total_users: i64,
    pub active_users: i64,
    pub disabled_users: i64,
    pub online_24h_users: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AppAdminUpdateUserRequest {
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub disabled: Option<bool>,
    #[serde(default)]
    pub disabled_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminOrganizationResponse {
    pub id: Uuid,
    pub name: String,
    pub slug: String,
    pub owner_user_id: Uuid,
    pub owner_display_name: String,
    pub owner_email: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<DateTime<Utc>>,
    pub member_count: i64,
    pub admin_count: i64,
    pub workspace_count: i64,
    pub project_count: i64,
    pub document_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminOrganizationsResponse {
    pub organizations: Vec<AppAdminOrganizationResponse>,
    pub total: i64,
    pub limit: i64,
    pub offset: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AppAdminUpdateOrganizationRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub slug: Option<String>,
    #[serde(default)]
    pub deleted: Option<bool>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminOrganizationMember {
    pub user_id: Uuid,
    pub display_name: String,
    pub email: String,
    pub role: String,
    pub added_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disabled_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminOrganizationWorkspace {
    pub id: Uuid,
    pub name: String,
    pub plan: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<DateTime<Utc>>,
    pub member_count: i64,
    pub project_count: i64,
    pub document_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminOrganizationDetailResponse {
    pub organization: AppAdminOrganizationResponse,
    pub members: Vec<AppAdminOrganizationMember>,
    pub workspaces: Vec<AppAdminOrganizationWorkspace>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminUserWorkspace {
    pub id: Uuid,
    pub name: String,
    pub plan: String,
    pub role: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminUserDocument {
    pub id: Uuid,
    pub name: String,
    pub kind: String,
    pub workspace_id: Uuid,
    pub workspace_name: String,
    pub updated_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminUserDetailResponse {
    pub user: AppAdminUserResponse,
    pub active_sessions: Vec<SessionEntryResponse>,
    pub workspaces: Vec<AppAdminUserWorkspace>,
    pub recent_documents: Vec<AppAdminUserDocument>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminWorkspaceResponse {
    pub id: Uuid,
    pub name: String,
    pub plan: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub logo_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub organization_id: Option<Uuid>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<DateTime<Utc>>,
    pub member_count: i64,
    pub owner_count: i64,
    pub project_count: i64,
    pub document_count: i64,
    pub trashed_document_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminWorkspacesResponse {
    pub workspaces: Vec<AppAdminWorkspaceResponse>,
    pub total: i64,
    pub limit: i64,
    pub offset: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AppAdminUpdateWorkspaceRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub plan: Option<String>,
    #[serde(default)]
    pub deleted: Option<bool>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminProjectResponse {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub workspace_name: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub archived_at: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<DateTime<Utc>>,
    pub member_count: i64,
    pub document_count: i64,
    pub trashed_document_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminProjectsResponse {
    pub projects: Vec<AppAdminProjectResponse>,
    pub total: i64,
    pub limit: i64,
    pub offset: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AppAdminUpdateProjectRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "deserialize_optional_string_double"
    )]
    pub description: Option<Option<String>>,
    #[serde(default)]
    pub archived: Option<bool>,
    #[serde(default)]
    pub deleted: Option<bool>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminProjectMember {
    pub user_id: Uuid,
    pub display_name: String,
    pub email: String,
    pub role: String,
    pub added_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disabled_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminProjectDocument {
    pub id: Uuid,
    pub name: String,
    pub kind: String,
    pub owner_user_id: Uuid,
    pub owner_display_name: String,
    pub owner_email: String,
    pub updated_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminProjectDetailResponse {
    pub project: AppAdminProjectResponse,
    pub members: Vec<AppAdminProjectMember>,
    pub documents: Vec<AppAdminProjectDocument>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminDocumentResponse {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub workspace_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_name: Option<String>,
    pub name: String,
    pub owner_user_id: Uuid,
    pub owner_display_name: String,
    pub owner_email: String,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub manifest_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbnail_url: Option<String>,
    pub latest_update_seq: i64,
    pub latest_snapshot_seq: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminDocumentsResponse {
    pub documents: Vec<AppAdminDocumentResponse>,
    pub total: i64,
    pub limit: i64,
    pub offset: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AppAdminUpdateDocumentRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub deleted: Option<bool>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminJobResponse {
    pub id: Uuid,
    pub kind: String,
    pub workspace_id: Uuid,
    pub workspace_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document_name: Option<String>,
    pub status: String,
    pub attempts: i32,
    pub started_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub finished_at: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminJobsResponse {
    pub jobs: Vec<AppAdminJobResponse>,
    pub total: i64,
    pub limit: i64,
    pub offset: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminAccessItemResponse {
    pub id: Uuid,
    pub kind: String,
    pub status: String,
    pub workspace_id: Uuid,
    pub workspace_name: String,
    pub email: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user_id: Option<Uuid>,
    pub role: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_role: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub invited_by_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub invited_by_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub token_prefix: Option<String>,
    pub created_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decided_at: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decided_by_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminAccessResponse {
    pub items: Vec<AppAdminAccessItemResponse>,
    pub total: i64,
    pub limit: i64,
    pub offset: i64,
    pub pending_invites: i64,
    pub pending_seat_requests: i64,
    pub expired_requests: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AppAdminCancelInviteRequest {
    #[serde(default)]
    pub confirmation: String,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AppAdminDecideSeatRequest {
    #[serde(default)]
    pub action: String,
    #[serde(default)]
    pub confirmation: String,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminAuditResponse {
    pub entries: Vec<AppAdminAuditEntry>,
    pub total: i64,
    pub limit: i64,
    pub offset: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppAdminOperationResponse {
    pub ok: bool,
    pub message: String,
    pub affected: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AppAdminSecurityActionRequest {
    #[serde(default)]
    pub confirmation: String,
    #[serde(default)]
    pub note: Option<String>,
}

#[allow(clippy::option_option)]
fn deserialize_optional_string_double<'de, D>(
    deserializer: D,
) -> Result<Option<Option<String>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Option::<String>::deserialize(deserializer).map(Some)
}

// --- /v1/users/resolve (M13.18 — share-invite helper) ----------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResolveUserRequest {
    pub email: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResolveUserResponse {
    pub id: Uuid,
    pub email: String,
    pub display_name: String,
}

// --- /v1/workspaces --------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateWorkspaceRequest {
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateWorkspaceRequest {
    #[serde(default)]
    pub name: Option<String>,
    /// `"free" | "starter" | "pro" | "team" | "org" | "enterprise"`.
    /// M13.20 plumbs plan strings through; billing enforcement still
    /// lives outside this codebase, so the API treats the value as
    /// an opaque tag and just persists it.
    #[serde(default)]
    pub plan: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceResponse {
    pub id: Uuid,
    pub name: String,
    pub plan: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Role of the requesting user in this workspace, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub your_role: Option<String>,
    /// Public URL of the uploaded workspace logo (cache-buster
    /// appended on upload). `None` when the workspace has not
    /// uploaded a logo yet — the UI renders an initial-based
    /// placeholder in that case.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logo_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspacesListResponse {
    pub workspaces: Vec<WorkspaceResponse>,
}

// --- /v1/workspaces/:id/members --------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddMemberRequest {
    pub user_id: Uuid,
    /// "owner" | "admin" | "editor" | "viewer"
    pub role: String,
}

/// M14.4: workspace admin UI invites by email instead of UUID.
/// Server resolves the email → user; M14.x added the
/// no-account branch so emails that don't match an existing user
/// land in `workspace_invites` and return a token URL.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InviteMemberRequest {
    pub email: String,
    /// "owner" | "admin" | "editor" | "viewer"
    pub role: String,
}

/// Response shape from `POST /v1/workspaces/{id}/invite` —
/// either an immediate member upsert (the email already had an
/// account) or a pending invite carrying a one-time token URL.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum InviteMemberResponse {
    Member(MemberResponse),
    Pending(PendingInviteResponse),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingInviteResponse {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub email: String,
    pub role: String,
    pub invited_by: Uuid,
    pub token_prefix: String,
    pub expires_at: DateTime<Utc>,
    pub created_at: DateTime<Utc>,
    /// One-time, returned only on create. Subsequent list calls
    /// omit this field — the secret is sha256-hashed at rest.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accept_token: Option<String>,
    /// Absolute URL the recipient can paste; the server only
    /// fills `accept_token` and the caller appends it to a known
    /// route. Filled in for convenience when the API knows its
    /// own external base URL.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accept_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingInvitesListResponse {
    pub invites: Vec<PendingInviteResponse>,
}

// ── Seat requests (M16.x) ───────────────────────────────────────────
// Mirrors Figma Pro's seat-upgrade request flow: a workspace member
// asks an admin for a higher-tier seat from a triggering action; the
// admin approves or denies. Requester gets 3 days of temp access via
// `expires_at` on pending rows.

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubmitSeatRequest {
    /// 'editor' or 'admin' — viewers cannot request 'viewer'.
    pub requested_role: String,
    /// 'dashboard' (default), 'create-file', 'edit-access', 'share'.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    /// Optional rationale shown to the admin.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecideSeatRequest {
    /// 'approve' | 'deny'.
    pub action: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeatRequestResponse {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub user_id: Uuid,
    pub user_email: String,
    pub user_display_name: String,
    pub current_role: String,
    pub requested_role: String,
    pub source: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decided_by: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decided_at: Option<DateTime<Utc>>,
    pub expires_at: DateTime<Utc>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeatRequestsListResponse {
    pub requests: Vec<SeatRequestResponse>,
}

/// Anonymous preview of a token URL — the recipient can call this
/// before logging in to confirm the invite is real.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InvitePreviewResponse {
    pub workspace_id: Uuid,
    pub workspace_name: String,
    pub role: String,
    /// Backward-compatible alias containing the same redacted value as
    /// `recipient_hint`. Never contains a full recipient address; empty for a
    /// reusable invite link.
    #[serde(default)]
    pub email: String,
    /// Redacted recipient identifier for an email-targeted invite (for example
    /// `***@example.com`). `None` denotes a reusable invite link.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recipient_hint: Option<String>,
    pub invited_by_display_name: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InviteAcceptResponse {
    pub member: MemberResponse,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateMemberRequest {
    pub role: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemberResponse {
    pub workspace_id: Uuid,
    pub user_id: Uuid,
    pub role: String,
    pub display_name: String,
    pub email: String,
    pub added_at: DateTime<Utc>,
    /// "full" for editor+/admin/owner, "view" for viewers. Lets the
    /// admin People panel render the right seat column without
    /// re-deriving from role on every cell.
    #[serde(default)]
    pub seat_type: String,
    /// "annual" | "monthly". Stubbed as "annual" until the billing
    /// table lands; the admin UI shows this directly.
    #[serde(default)]
    pub billing_cycle: String,
    /// Latest session.created_at — proxy for last login. None when
    /// the user hasn't logged in since session tracking started.
    #[serde(default)]
    pub last_active_at: Option<DateTime<Utc>>,
    /// `users.last_seen_at` — best-effort per-user API-touch
    /// heartbeat. Different signal from `last_active_at`: this one
    /// is "actively making API calls right now", which the admin
    /// People panel uses to render an "Online" pill. None until
    /// the user makes their first authenticated request after the
    /// column landed (migration 0031). The auth-middleware throttle
    /// (Redis SETNX, 60s TTL) keeps writes to once-per-minute-per-
    /// user; that wiring lands in a follow-up task.
    #[serde(default)]
    pub last_seen_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MembersListResponse {
    pub members: Vec<MemberResponse>,
    /// Cursor for the next page in `(added_at, user_id)` order
    /// (ascending). `None` means the caller saw the last page.
    /// Field is additive; legacy clients ignore it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_cursor: Option<String>,
}

// --- /v1/me/stars (per-user starred documents) -----------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StarredDocumentsResponse {
    pub document_ids: Vec<Uuid>,
}

/// `GET /v1/me/project-stars` — project-level favorites, used by
/// the All Projects grid to render the heart fill state.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StarredProjectsResponse {
    pub project_ids: Vec<Uuid>,
}

/// Single project member row, returned by GET / POST endpoints.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectMember {
    pub user_id: Uuid,
    pub email: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub role: String,
    pub added_at: DateTime<Utc>,
}

/// `GET /v1/projects/{id}/members` response.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ProjectMembersListResponse {
    pub members: Vec<ProjectMember>,
}

/// `POST /v1/projects/{id}/members`. Either `user_id` or `email`
/// is required; the handler resolves `email` against the users
/// table and 404s when it doesn't match a registered user.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AddProjectMemberRequest {
    #[serde(default)]
    pub user_id: Option<Uuid>,
    #[serde(default)]
    pub email: Option<String>,
    pub role: String,
}

/// `PATCH /v1/projects/{id}/members/{user_id}` — role change.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UpdateProjectMemberRequest {
    pub role: String,
}

// --- /v1/workspaces/:id/projects -------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateProjectRequest {
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateProjectRequest {
    #[serde(default)]
    pub name: Option<String>,
    /// M14.x: when `Some(true)` and the project is currently active,
    /// the handler stamps `archived_at = now()`. When `Some(false)`
    /// and the project is currently archived, it clears the column.
    /// `None` leaves the archive state untouched.
    #[serde(default)]
    pub archived: Option<bool>,
    /// Freeform project description. Double-Option semantics:
    /// `Some(Some(s))` writes the text, `Some(None)` clears the
    /// column to NULL, `None` (field absent) leaves it untouched.
    /// Serialized as the regular `"description": "...|null"` shape
    /// so clients don't need to know about the double-Option.
    #[serde(
        default,
        deserialize_with = "deserialize_optional_string_double",
        skip_serializing_if = "Option::is_none"
    )]
    pub description: Option<Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectResponse {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub name: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Timestamp the project entered Trash. Present only on
    /// `?trash=true` listings (and immediately after a soft delete);
    /// active/restored projects return `None`.
    #[serde(default)]
    pub deleted_at: Option<DateTime<Utc>>,
    /// True when the project has been archived (collapsed in the
    /// sidebar's "Archived" section). Derived server-side from
    /// `archived_at IS NOT NULL` so the client never has to sniff
    /// the timestamp.
    #[serde(default)]
    pub archived: bool,
    /// Timestamp the project was archived, or `None` when active.
    #[serde(default)]
    pub archived_at: Option<DateTime<Utc>>,
    /// Freeform description shown in the Project Settings modal.
    /// `None` when no description has been set.
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectsListResponse {
    pub projects: Vec<ProjectResponse>,
}

// --- /v1/documents ---------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateDocumentRequest {
    pub workspace_id: Uuid,
    #[serde(default)]
    pub project_id: Option<Uuid>,
    pub name: String,
    /// M14.x: when true, the doc is treated as a personal draft —
    /// exempt from the workspace plan cap and creatable by any
    /// signed-in user regardless of workspace role. Matches
    /// Figma's "click Design from Drafts always works" pattern.
    #[serde(default)]
    pub draft: bool,
    /// Document kind — `"design"` (default) or `"board"` (FigJam-
    /// style whiteboard). Backward-compatible: older clients that
    /// don't send this field land as `None` and the handler
    /// substitutes `"design"`. Validated against the same
    /// allow-list the migration's CHECK constraint enforces.
    #[serde(default)]
    pub kind: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateDocumentRequest {
    #[serde(default)]
    pub name: Option<String>,
    /// `Some(None)` to detach from a project, `Some(Some(id))` to move,
    /// `None` (field absent) to leave unchanged.
    ///
    /// Default serde behavior would collapse a JSON `null` into the
    /// same `None` we'd get from the field being absent — losing the
    /// "detach" intent. `deserialize_with = …double_option…` makes
    /// the present-but-null case land as `Some(None)`.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "deserialize_optional_uuid_double"
    )]
    pub project_id: Option<Option<Uuid>>,
}

// The `Option<Option<T>>` shape is intentional — it's the
// canonical serde pattern for "field absent / field=null /
// field=value" tri-state. Clippy's `option_option` lint flags it
// reflexively; allow the warning at this single call site rather
// than reshape the public DTO.
#[allow(clippy::option_option)]
fn deserialize_optional_uuid_double<'de, D>(
    deserializer: D,
) -> Result<Option<Option<Uuid>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    // The field IS present (otherwise `#[serde(default)]` would have
    // short-circuited us). Parse it as `Option<Uuid>` (null → None,
    // string → Some(uuid)), then wrap to flag "present" upstream.
    Option::<Uuid>::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentResponse {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Option<Uuid>,
    pub name: String,
    pub owner_user_id: Uuid,
    pub schema_version: i32,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Monotonic collaboration-baseline cursor. The single-document GET
    /// includes it so the viewer can prove the manifest it is about to load
    /// was fetched on the same side of a restore/merge as its realtime
    /// admission. Bulk/list responses may omit it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document_revision: Option<i64>,
    /// Caller-specific last-open timestamp. Present on list responses
    /// that opt into recent-view ordering; omitted on legacy paths.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_viewed_at: Option<DateTime<Utc>>,
    /// Effective role of the requesting user on this document, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub your_role: Option<String>,
    /// URL of a converter-produced manifest (M13 import path).
    /// `None` for documents created via `POST /v1/documents`. The
    /// viewer reads this and bootstraps from the manifest before
    /// attaching realtime for presence.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manifest_url: Option<String>,
    /// URL of a 256-512px PNG preview emitted by the converter
    /// (M13.15). Files-page grid uses this as the card image; absent
    /// for non-imported docs, in which case the client falls back to
    /// a deterministic initial-letter tile.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumbnail_url: Option<String>,
    /// Free-form tags attached to this document (e.g. "WIP",
    /// "review", "client-x"). M0+ — owned by the document-tags
    /// endpoints; populated by `list_documents` via a batched
    /// fan-out so older clients (and the per-doc GET path) can
    /// safely treat the array as empty.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    /// Document kind — `"design"` (legacy Figma viewer) or
    /// `"board"` (FigJam-style whiteboard). Defaults to
    /// `"design"` for any row that predates migration 0035.
    /// Always emitted so clients can route the right viewer
    /// without an extra round-trip.
    #[serde(default = "default_document_kind")]
    pub kind: String,
    /// Backing column from migration 0039 — set when this row was
    /// created via `POST /v1/documents/{id}/fork`. NULL for the
    /// vast majority of docs (regular create / import / duplicate).
    /// The files page renders a "Forked from <name>" chip when this
    /// is populated; downstream tooling builds lineage graphs off
    /// the index. Skipped on the wire when NULL so older clients
    /// stay strict-shape-compatible.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub forked_from_document_id: Option<Uuid>,
}

/// Default kind for `DocumentResponse` when (de)serialising an
/// older payload that predates the `kind` column. Keeps the new
/// field non-optional on the wire without breaking peers that
/// roll forward in lockstep.
fn default_document_kind() -> String {
    "design".to_owned()
}

/// Body of `POST /v1/documents/import`. Built by the files-app
/// after a successful POST to `converter_app/api/convert`:
///
/// 1. UI uploads the .fig to the converter, gets back `manifestUrl`.
/// 2. UI POSTs `{ workspace_id, name, manifest_url: manifestUrl }`
///    here.
/// 3. API fetches and validates that manifest against the shared
///    converter wire contract, then creates a document row and stamps
///    `manifest_url` so the viewer and canonical exporter read the
///    same immutable baseline.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportDocumentRequest {
    pub workspace_id: Uuid,
    #[serde(default)]
    pub project_id: Option<Uuid>,
    /// When true, import into the caller's personal drafts. Draft imports
    /// require workspace membership but do not consume the workspace's active
    /// document allowance. A draft cannot also target a project.
    #[serde(default)]
    pub draft: bool,
    pub name: String,
    pub manifest_url: String,
    /// Optional preview image URL extracted from the .fig archive's
    /// `thumbnail.png`. When omitted, API import derives the URL from
    /// top-level `thumbnailUrl` or `preview.thumbnailUrl` in the
    /// validated manifest before falling back to no thumbnail.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbnail_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentsListResponse {
    pub documents: Vec<DocumentResponse>,
    pub next_offset: Option<i64>,
    /// Cursor-pagination companion to `next_offset` — opaque
    /// `base64url(<updated_at>;<id>)` string the client passes back as
    /// `?cursor=` to fetch the next page. Additive: legacy clients
    /// ignore this and keep using `next_offset` + `?offset=`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_cursor: Option<String>,
}

// --- /v1/documents/:id/versions (M14.x — version history) ------------------

/// One row from `document_snapshots`, projected into a UI-friendly shape.
/// `id` is a synthetic UUIDv5 derived from `(document_id, page_id,
/// snapshot_seq)` so the frontend has a stable handle without exposing
/// the composite primary key; `snapshot_seq` is the field every other
/// endpoint accepts as the version selector.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentVersionEntry {
    pub id: Uuid,
    pub snapshot_seq: i64,
    /// `page_id` the snapshot belongs to. A doc has many pages, each
    /// rolled up independently — the UI displays this alongside the
    /// timestamp so users can distinguish "page A at 4:32 PM" from
    /// "page B at 4:33 PM".
    pub page_id: String,
    /// Every page represented by this document-level checkpoint. Older
    /// servers returned one row per page; the collaboration-safe history
    /// surface groups them while retaining `page_id` as the first-page
    /// compatibility field.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub page_ids: Vec<String>,
    pub created_at: DateTime<Utc>,
    /// Author of the snapshot. `None` for now — the schema doesn't yet
    /// track who authored the CRDT batch that triggered the snapshot.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_by_user_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_by_display_name: Option<String>,
    pub byte_size: i64,
    /// Optional human label (autosave naming etc.). None until
    /// labeling lands.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub operation_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_snapshot_seq: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentVersionsResponse {
    pub versions: Vec<DocumentVersionEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentVersionPreviewPage {
    pub page_id: String,
    /// The latest page checkpoint at or before the requested document
    /// revision. Pages are checkpointed independently, so this can be lower
    /// than `DocumentVersionPreviewResponse.snapshot_seq`.
    pub source_snapshot_seq: i64,
    pub byte_size: i64,
    /// Standard padded base64 of the immutable zstd-wrapped Yjs update.
    pub update_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentVersionPreviewResponse {
    pub document_id: Uuid,
    pub snapshot_seq: i64,
    pub pages: Vec<DocumentVersionPreviewPage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateNamedVersionRequest {
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_head_seq: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub operation_id: Option<Uuid>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UpdateNamedVersionRequest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// Omitted leaves the description unchanged; `null` clears it.
    #[serde(
        default,
        deserialize_with = "deserialize_optional_string_double",
        skip_serializing_if = "Option::is_none"
    )]
    pub description: Option<Option<String>>,
}

/// Body of `POST /v1/documents/{id}/versions/{seq}/restore`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RestoreVersionRequest {
    /// Optimistic concurrency fence. A stale history panel must not silently
    /// replace edits that landed after it opened.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_head_seq: Option<i64>,
    /// Client-generated retry key. Repeating the same operation is safe.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub operation_id: Option<Uuid>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RestoreVersionResponse {
    pub version: DocumentVersionEntry,
    pub before_restore_version: DocumentVersionEntry,
    pub previous_head_seq: i64,
    pub restored_head_seq: i64,
    pub operation_id: Uuid,
    /// Every connected peer must re-bootstrap at `restored_head_seq`; applying
    /// a restore on top of an old in-memory CRDT would resurrect stale edits.
    pub reload_required: bool,
}

// --- /v1/documents/:id/branches (version lineage + review + merge) --------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BranchResponse {
    pub id: Uuid,
    pub main_document_id: Uuid,
    pub branch_document_id: Uuid,
    pub name: String,
    pub status: String,
    pub review_status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review_description: Option<String>,
    pub base_main_snapshot_seq: i64,
    pub last_main_snapshot_seq: i64,
    pub created_by_user_id: Uuid,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub archived_at: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub merged_at: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub merge_snapshot_seq: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BranchListResponse {
    pub branches: Vec<BranchResponse>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateBranchRequest {
    pub name: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UpdateBranchRequest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BranchChange {
    pub page_id: String,
    /// `added` | `edited` | `removed`.
    pub change_kind: String,
    pub branch_changed: bool,
    pub main_changed: bool,
    pub conflict: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_snapshot_seq: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub main_snapshot_seq: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch_snapshot_seq: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BranchReviewerResponse {
    pub user_id: Uuid,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub responded_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BranchReviewResponse {
    pub branch: BranchResponse,
    pub changes: Vec<BranchChange>,
    pub reviewers: Vec<BranchReviewerResponse>,
    pub changed_count: usize,
    pub conflict_count: usize,
    pub main_head_seq: i64,
    pub branch_head_seq: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RequestBranchReviewRequest {
    #[serde(default)]
    pub reviewer_ids: Vec<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RespondBranchReviewRequest {
    /// `approved` | `changes_suggested`.
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BranchConflictResolution {
    pub page_id: String,
    /// `main` | `branch`.
    pub choice: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ApplyBranchOperationRequest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_main_head_seq: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_branch_head_seq: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub operation_id: Option<Uuid>,
    #[serde(default)]
    pub resolutions: Vec<BranchConflictResolution>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BranchOperationResponse {
    pub branch: BranchResponse,
    pub before_checkpoint_seq: i64,
    pub result_checkpoint_seq: i64,
    pub operation_id: Uuid,
    pub changed_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BranchConflictResponse {
    pub id: Uuid,
    pub operation_kind: String,
    pub operation_id: Uuid,
    pub page_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_snapshot_seq: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub main_snapshot_seq: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch_snapshot_seq: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolution: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BranchConflictsResponse {
    pub conflicts: Vec<BranchConflictResponse>,
}

// --- /v1/documents/:id/share -----------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpsertShareRequest {
    /// Currently only `"user"`.
    pub principal_type: String,
    pub principal_id: Uuid,
    /// "viewer" | "commenter" | "editor" | "owner"
    pub role: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareEntryResponse {
    pub document_id: Uuid,
    pub workspace_id: Uuid,
    pub principal_type: String,
    pub principal_id: Uuid,
    pub role: String,
    pub added_at: DateTime<Utc>,
    /// User display name when the principal is a user. Omitted for
    /// non-user principals (groups/teams). Populated by a JOIN on
    /// the share list query (M13.18).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareListResponse {
    pub shares: Vec<ShareEntryResponse>,
}

// --- /v1/documents/:id/edit-requests --------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentEditRequestResponse {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub document_id: Uuid,
    pub requester_user_id: Uuid,
    pub requester_display_name: String,
    pub requester_email: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub requester_avatar_url: Option<String>,
    /// `pending` | `approved` | `denied`.
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decided_by_user_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decided_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentEditRequestsListResponse {
    pub requests: Vec<DocumentEditRequestResponse>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MyDocumentEditRequestResponse {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub request: Option<DocumentEditRequestResponse>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecideDocumentEditRequest {
    /// `approve` | `deny`.
    pub action: String,
}

// --- /v1/documents/:id/session ---------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RealtimeSessionResponse {
    pub doc_id: Uuid,
    pub workspace_id: Uuid,
    /// Monotonic baseline-replacement cursor observed while minting this
    /// session. Browsers retain the first value and compare every reconnect so
    /// a restore/merge missed while offline still fences the stale document.
    pub document_revision: i64,
    /// Effective document role bound into the realtime JWT.
    pub role: String,
    /// Browser/realtime orchestration compatibility version. Version
    /// 2 requires the SESSION_STATUS frame before live subdoc sync.
    pub protocol_version: u8,
    pub ws_url: String,
    pub token: String,
    pub expires_in: i64,
}

// --- /v1/documents/:id/viewers ---------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ViewerEntry {
    pub user_id: Uuid,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    pub display_name: String,
    pub last_active: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ViewersResponse {
    pub viewers: Vec<ViewerEntry>,
}

// --- /v1/documents/:id/jobs + /v1/jobs/:id (M7.3) --------------------------

/// Client-side enqueue request. `kind` is the snake-cased
/// `JobKind`; `payload` carries the kind-specific input from
/// `figma_domain::jobs::payload`. Supplying an `idempotency_key`
/// makes the resulting `job_id` deterministic across retries: two
/// requests with the same `(workspace, document, kind, key)` collapse
/// onto a single `job_executions` row.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnqueueJobRequest {
    pub kind: String,
    #[serde(default)]
    pub payload: serde_json::Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub idempotency_key: Option<String>,
}

/// Full job state as the API exposes it. Mirrors a single
/// `job_executions` row — added fields go to the bottom so older
/// clients keep deserializing.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobResponse {
    pub id: Uuid,
    pub kind: String,
    pub workspace_id: Uuid,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document_id: Option<Uuid>,
    /// One of `in_progress` | `completed` | `failed`.
    pub status: String,
    pub attempts: i32,
    pub started_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub finished_at: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// Typed result blob — opaque to the API, defined per-kind in
    /// `figma_domain::jobs::result`. Decode using the same shape
    /// the worker stamped.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<serde_json::Value>,
}

// --- /v1/documents/:id/comments (M14.5) -----------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentAttachmentInput {
    pub asset_url: String,
    pub content_type: String,
    pub byte_size: i64,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentAttachmentResponse {
    pub id: Uuid,
    pub asset_url: String,
    /// Short-lived browser-readable URL minted from `asset_url`.
    /// The stable storage URL remains the value clients submit on edits.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub download_url: Option<String>,
    pub content_type: String,
    pub byte_size: i64,
    pub sha256: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateCommentRequest {
    pub body: String,
    /// Optional parent comment id — present makes this a reply.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<Uuid>,
    /// Optional Figma scene-graph node the comment is pinned to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node_id: Option<String>,
    /// Opaque document page key for a canvas-pinned comment.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_id: Option<String>,
    /// World-space canvas position. Both coordinates must be present
    /// together; the API rejects partial anchors.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position_x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position_y: Option<f64>,
    /// Relative position inside `node_id`, used to keep an attached
    /// comment with its top-level frame/component/group when moved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor_offset_x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor_offset_y: Option<f64>,
    /// Optional click-drag comment region. The persisted position is
    /// the region's lower-right pin; width/height extend up and left.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region_width: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region_height: Option<f64>,
    /// Up to five images/GIFs uploaded through the document asset
    /// endpoint with `purpose=comment`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachments: Vec<CommentAttachmentInput>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UpdateCommentRequest {
    #[serde(default)]
    pub body: Option<String>,
    /// `Some(true)` resolves, `Some(false)` reopens, `None`
    /// leaves the resolution state untouched.
    #[serde(default)]
    pub resolved: Option<bool>,
    /// Optional relocation patch. Explicit clear flags avoid the
    /// ambiguity between an omitted JSON property and `null`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node_id: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub detach_node: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position_x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position_y: Option<f64>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub clear_position: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor_offset_x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor_offset_y: Option<f64>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub clear_anchor_offset: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region_width: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region_height: Option<f64>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub clear_region: bool,
    /// When present, replaces the comment's complete attachment list.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attachments: Option<Vec<CommentAttachmentInput>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentResponse {
    pub id: Uuid,
    pub document_id: Uuid,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author_user_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author_display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author_avatar_url: Option<String>,
    pub body: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position_x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position_y: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor_offset_x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor_offset_y: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region_width: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region_height: Option<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachments: Vec<CommentAttachmentResponse>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_at: Option<DateTime<Utc>>,
    /// Requesting user's read marker. `None` means this comment is unread for
    /// that user; authored comments are returned as read automatically.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub read_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// UUIDs of users explicitly mentioned in `body`.
    #[serde(default)]
    pub mentions: Vec<Uuid>,
    /// Emoji-reaction tally for this comment. Keys are raw unicode
    /// emoji strings ("👍", "❤️"); values carry the live count and a
    /// `me_reacted` flag scoped to the requesting user. Empty when no
    /// one has reacted yet — `skip_serializing_if` keeps the JSON
    /// surface unchanged for legacy clients.
    #[serde(default, skip_serializing_if = "std::collections::HashMap::is_empty")]
    pub reactions: std::collections::HashMap<String, ReactionCount>,
    /// True when at least one row exists in `comment_revisions` for
    /// this comment — i.e. the body has been edited at least once
    /// since creation. Computed via a JOIN in `list_comments` /
    /// single-comment lookups; legacy clients that don't know about
    /// the field simply ignore it (`skip_serializing_if`).
    #[serde(default, skip_serializing_if = "is_false")]
    pub edited: bool,
    /// Number of historical revisions stored for this comment.
    /// Mirrors `COUNT(*) FROM comment_revisions WHERE comment_id = c.id`.
    /// Always paired with `edited`: a zero count means `edited = false`.
    /// Emitted only when non-zero so the JSON surface for never-edited
    /// comments stays byte-identical to pre-history clients.
    #[serde(default, skip_serializing_if = "is_zero_i32")]
    pub edit_count: i32,
}

/// Helper for `skip_serializing_if` on `bool` fields where the
/// "absent" wire shape should be indistinguishable from `false`.
fn is_false(b: &bool) -> bool {
    !*b
}

/// Helper for `skip_serializing_if` on integer counts that default
/// to zero.
fn is_zero_i32(n: &i32) -> bool {
    *n == 0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentsListResponse {
    pub comments: Vec<CommentResponse>,
    /// Opaque cursor for the next page. Absent when the current page
    /// is the last. Added in the M0 cursor-pagination pass — appended
    /// at the end of the struct so existing clients ignore it and the
    /// JSON surface for the populated-comments case stays stable
    /// (`skip_serializing_if`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_cursor: Option<String>,
}

// --- /v1/notifications (M13.17) --------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationResponse {
    pub id: Uuid,
    /// Producer event, e.g. `"document_shared"`.
    pub kind: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub body: String,
    /// Optional relative URL the client can route to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actor_user_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actor_display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actor_email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actor_avatar_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document_name: Option<String>,
    /// N1: source workspace the notification belongs to. Populated
    /// by new producers; absent on legacy rows (treated as "no
    /// source" by the bell-popover filter).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_name: Option<String>,
    /// `true` when the row belongs to the "Requests" sub-tab set
    /// (document_shared, workspace_member_added). Lets the client
    /// render Accept/Decline buttons + populate the Requests count
    /// without maintaining its own kind list.
    #[serde(default)]
    pub is_request: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub read_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationsListResponse {
    pub notifications: Vec<NotificationResponse>,
    pub unread_count: i64,
    /// Cursor for the next page in `(created_at, id)` order (newest
    /// first). `None` means the caller saw the last page. Additive
    /// — legacy clients still get the leading slice via `?limit=`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_cursor: Option<String>,
}

// --- /v1/me/notification-prefs --------------------------------------------

/// Map of preference key → enabled. Absent keys are treated by the
/// client as `true` (default-on); only explicit toggles are stored.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct NotificationPrefsResponse {
    pub prefs: std::collections::HashMap<String, bool>,
}

/// Body of `PATCH /v1/me/notification-prefs`. Each (key, value)
/// pair is upserted in a single transaction; values not present
/// in `prefs` are left untouched.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PatchNotificationPrefsRequest {
    pub prefs: std::collections::HashMap<String, bool>,
}

/// `GET /v1/me/ui-preferences` response. `prefs` is the raw
/// JSONB blob the client stored — schema owned by the frontend.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UiPrefsResponse {
    pub prefs: serde_json::Value,
}

/// Body of `PATCH /v1/me/ui-preferences`. The server SHALLOW-
/// merges `prefs` into the stored blob; keys with a `null` value
/// are removed.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PatchUiPrefsRequest {
    pub prefs: serde_json::Value,
}

// --- /v1/workspaces/{id}/admin/overview -------------------------------------

/// Aggregate shape powering the admin Dashboard + Billing panels.
/// Counts are live; billing-side fields are deterministic stubs
/// derived from `workspaces.created_at` until M16 wires real
/// Stripe-backed billing.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminOverviewResponse {
    pub workspace_id: Uuid,
    pub workspace_name: String,
    pub seats: AdminSeatsSummary,
    pub billing: AdminBillingSummary,
    pub ai_credits: AdminAiCreditsSummary,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminSeatsSummary {
    pub total: i32,
    pub assigned: i32,
    /// `i32::MAX` when the workspace is on an unlimited plan.
    pub available: i32,
    pub view_only: i32,
    /// Future split: most workspaces will have all `annual` until
    /// Stripe-driven monthly seats land. Today both rows render
    /// from this single value.
    pub annual_assigned: i32,
    pub monthly_assigned: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminBillingSummary {
    /// Raw plan tag (matches `workspaces.plan` column).
    pub plan: String,
    /// Display label for the plan, capitalized.
    pub plan_label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub renews_at: Option<DateTime<Utc>>,
    /// Minor units to avoid floating-point surprises.
    pub next_invoice_amount_cents: i64,
    pub next_invoice_currency: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_invoice_due_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminAiCreditsSummary {
    pub people_using: i32,
    pub people_at_limit: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reset_at: Option<DateTime<Utc>>,
    pub paid_credits_purchased: bool,
}

// --- /v1/workspaces/{id}/admin/unassigned-drafts --------------------------

/// One ex-member that still owns drafts in the workspace. Drives
/// the admin Content → "Unassigned drafts" table.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminUnassignedOwnerSummary {
    pub owner_user_id: Uuid,
    pub display_name: String,
    pub email: String,
    /// Number of draft docs (project_id IS NULL) owned by this
    /// ex-member in the workspace.
    pub files_count: i32,
    /// Most-recent `updated_at` across this owner's drafts. Used as
    /// a proxy for "removed" until we track membership history.
    pub latest_updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminUnassignedDraftsResponse {
    pub owners: Vec<AdminUnassignedOwnerSummary>,
}

// --- /v1/workspaces/{id}/admin/invoices -----------------------------------

/// One invoice row in the admin Billing → Invoice history table.
/// Status mirrors Stripe ("paid" | "open" | "void" | "uncollectible")
/// so the eventual real-billing migration is column-compatible.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminInvoiceItem {
    pub id: Uuid,
    pub number: String,
    pub period_start: DateTime<Utc>,
    pub period_end: DateTime<Utc>,
    pub issued_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub paid_at: Option<DateTime<Utc>>,
    pub amount_cents: i64,
    pub currency: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminInvoicesResponse {
    pub invoices: Vec<AdminInvoiceItem>,
}

// --- /v1/workspaces/{id}/admin/npm-packages -------------------------------

/// One package published to the workspace's npm registry. Empty
/// list = the admin panel renders the orbit/CTA empty-state.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminNpmPackageItem {
    pub id: Uuid,
    pub name: String,
    pub latest_version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminNpmPackagesResponse {
    pub packages: Vec<AdminNpmPackageItem>,
}

// --- /v1/workspaces/{id}/admin/connected-projects -------------------------

/// One project surfaced in the admin Content → "Connected projects"
/// tab. `files_count` is the number of non-deleted docs in the
/// project; `latest_updated_at` is the most recent doc activity
/// (None when the project has no docs yet). `archived` mirrors a
/// future `projects.archived` column; hardcoded false until that
/// column lands.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminConnectedProjectSummary {
    pub project_id: Uuid,
    pub name: String,
    pub files_count: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latest_updated_at: Option<DateTime<Utc>>,
    pub archived: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminConnectedProjectsResponse {
    pub projects: Vec<AdminConnectedProjectSummary>,
}

// --- /v1/workspaces/{id}/admin/audit-log -----------------------------------

/// One row from `workspace_audit_log`, with the actor's display
/// name pre-joined so the admin Activity panel can render without
/// an extra round trip. `actor_user_id` + `actor_display_name`
/// are both `None` when the underlying user row was deleted (FK
/// is ON DELETE SET NULL); the UI renders a generic "Removed
/// member" label in that case. `target_id` is None for workspace-
/// scope events (e.g. plan changes) that don't have a single
/// addressable target.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditLogEntry {
    pub id: Uuid,
    pub action: String,
    pub target_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actor_user_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actor_display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditLogResponse {
    pub entries: Vec<AuditLogEntry>,
}

// --- Errors ----------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ErrorResponse {
    pub code: String,
    pub message: String,
}

impl ErrorResponse {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }
}

// --- /v1/documents/reorder -------------------------------------------------

/// Single (document_id, sort_order) pair in a bulk reorder request.
/// `sort_order` is signed so callers can move a card "below" the
/// current floor without first re-numbering — we sort DESC so a
/// larger number means earlier in the grid.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentSortOrderEntry {
    pub document_id: Uuid,
    pub sort_order: i32,
}

/// `POST /v1/documents/reorder` body. The frontend sends the full
/// new ordering for the visible grid in a single shot; the backend
/// updates each row in one transaction. Caller must have at least
/// Editor on EACH document's workspace; duplicates rejected.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReorderDocumentsRequest {
    pub orders: Vec<DocumentSortOrderEntry>,
}

// --- /v1/documents/:id/share-tokens (M16+ public share links) --------------

/// Body of `POST /v1/documents/{id}/share-tokens`. Owner/editor of the
/// doc mints a public token a non-member can present to view (or edit,
/// when `role = "editor"`) the document without authenticating.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateShareTokenRequest {
    /// `"viewer" | "editor"`.
    pub role: String,
    /// Optional TTL in seconds. `None` = token never expires.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_in_seconds: Option<i64>,
}

/// Response from `POST /v1/documents/{id}/share-tokens`. The raw
/// `token` is shown ONCE — subsequent list calls only return the
/// prefix. `share_url` is the deep-link the owner pastes anywhere.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateShareTokenResponse {
    pub id: Uuid,
    /// Plain-text secret. Returned only on create; never again.
    pub token: String,
    pub token_prefix: String,
    /// `{FIGMA_EXTERNAL_BASE_URL}/share/#share={token}` — convenience URL
    /// the owner can copy directly. The bearer stays in the fragment and is
    /// never sent to an edge access log or Referer header.
    pub share_url: String,
    pub role: String,
    pub created_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareTokenEntry {
    pub id: Uuid,
    pub token_prefix: String,
    pub role: String,
    pub created_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<DateTime<Utc>>,
    /// Always `false` on list (the default query excludes revoked
    /// rows). Field kept on the DTO so future "show revoked too"
    /// query flags can extend the same shape.
    pub revoked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareTokensListResponse {
    pub tokens: Vec<ShareTokenEntry>,
}

// --- /v1/share/inspect + /v1/share/session (public, no auth) ---------------

/// Fixed-path anonymous preview exchange. The bearer is carried in the JSON
/// body instead of the request URI so reverse proxies and tracing layers do
/// not persist it in access logs.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SharePreviewRequest {
    pub token: String,
}

/// Anonymous preview of a share token. The viewer calls this with
/// just the token in a fixed-path JSON request — no `Authorization` header — to learn
/// which document the link points to and what role it confers. 401
/// when the token is unknown, revoked, or expired.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SharePreviewResponse {
    pub document_id: Uuid,
    pub workspace_id: Uuid,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<Uuid>,
    pub owner_user_id: Uuid,
    pub schema_version: i32,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Same baseline-replacement cursor returned by account-backed document
    /// metadata and realtime session admission.
    pub document_revision: i64,
    pub role: String,
    pub document_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub manifest_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document_thumbnail_url: Option<String>,
    #[serde(default = "default_document_kind")]
    pub kind: String,
}

/// Bearer plus optional identity continuity hint for `POST /v1/share/session`.
/// The server generates a fresh guest id when omitted. The browser stores the
/// returned id in per-tab session storage and supplies it on reconnect so one
/// anonymous tab has stable cursor/presence identity without turning the share
/// token itself into one giant participant shared by every visitor.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ShareSessionRequest {
    pub token: String,
    #[serde(default)]
    pub guest_id: Option<Uuid>,
}

/// Public realtime session response. `guest_id` is the visible participant
/// identity; `authorization_id` is the hidden share-grant subject used for
/// epoch checks and revocation. `token` always has the normal realtime
/// audience and is accepted only by the routed realtime node.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareSessionResponse {
    pub document_id: Uuid,
    pub doc_id: Uuid,
    pub workspace_id: Uuid,
    pub document_revision: i64,
    pub role: String,
    pub protocol_version: u8,
    pub ws_url: String,
    pub token: String,
    pub guest_id: Uuid,
    pub authorization_id: Uuid,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub share_expires_at: Option<DateTime<Utc>>,
    /// Deprecated compatibility alias for older share landing builds.
    pub access_token: String,
    pub token_type: String,
    pub expires_in: i64,
}

// --- M14.x: per-workspace generic invite links (admin People panel) --------
// APPEND-ONLY anchor: workspace_invite_links_dto_v1
//
// Backed by the `workspace_invite_links` table (migration 0026). One
// active row per (workspace_id, role); the rotate flow flips the old
// row to `enabled = FALSE` and inserts a fresh row in the same tx.
// The raw token is returned exactly once at create/rotate time —
// list responses only carry the visible prefix.

/// Body of `POST /v1/workspaces/{id}/invite-links`. `role` is one of
/// `"editor" | "viewer"`. The handler rotates an existing enabled
/// row for that (workspace, role) if one exists, otherwise inserts.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateInviteLinkRequest {
    pub role: String,
}

/// One row in the admin invite-links list. `share_url` is omitted
/// for list responses (the raw token isn't stored) and populated
/// only on create/rotate so the UI can copy it once.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InviteLinkResponse {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub role: String,
    pub token_prefix: String,
    pub enabled: bool,
    pub created_at: DateTime<Utc>,
    pub rotated_at: DateTime<Utc>,
    /// Present only on create/rotate. Subsequent GETs omit this
    /// because the raw token isn't recoverable from `token_hash`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
    /// Present only on create/rotate (built from the fresh token).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub share_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InviteLinksListResponse {
    pub links: Vec<InviteLinkResponse>,
}

/// Body of `PATCH /v1/workspaces/{id}/invite-links` — flips every
/// row for the workspace to the requested state. Powers the
/// "Turn off invite links" / "Turn on invite links" toggle in the
/// admin People panel's invite modal.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SetInviteLinksEnabledRequest {
    pub enabled: bool,
}

// --- /healthz/deep (extended dependency health probe) ---------------------
// APPEND-ONLY anchor: deep_health_dto_v1
//
// Companion to `/healthz` (liveness, always 200) and `/readyz`
// (kubelet readiness, cached). Operators hit `/healthz/deep` from
// a dashboard or runbook to see *which* dependency is unhappy
// without crawling logs. Each probe runs against a real network
// round-trip with a short timeout; the response carries per-dep
// status + latency so a slow PG is visible even when nothing is
// outright failing.

/// One dependency's probe result. `latency_ms` is None when the
/// probe was skipped (no client wired in this binary, dev mode
/// without S3 creds, etc.). `note` carries the error message for
/// failures and the reason for skips.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DependencyHealth {
    /// `"postgres" | "redis" | "nats" | "s3"`.
    pub name: String,
    /// `"ok" | "fail" | "skipped"`.
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latency_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// Response from `GET /healthz/deep`. `status` rolls the per-dep
/// rows up: all `ok` → `"ok"` (200); any non-DB `fail` → `"degraded"`
/// (still 200 so the LB doesn't bounce the pod on a transient
/// non-critical blip); DB `fail` → `"fail"` (503, DB is required).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeepHealthResponse {
    pub status: String,
    pub uptime_seconds: i64,
    pub dependencies: Vec<DependencyHealth>,
}

// --- /v1/workspaces/{id}/admin/metrics ------------------------------------
// APPEND-ONLY anchor: admin_metrics_dto_v1
//
// Aggregate usage stats for the admin Dashboard. All counts are
// live; storage is the byte sum across `document_snapshots` joined
// against live (non-deleted) docs, with a prettified companion
// string so the UI doesn't need to re-implement the divisor math.
// Top contributors are the top 5 users by docs owned in the
// workspace.

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceMetricsResponse {
    pub document_count: i64,
    pub draft_count: i64,
    pub trashed_count: i64,
    pub project_count: i64,
    pub member_count: i64,
    pub admin_count: i64,
    pub comment_count: i64,
    /// Sum of `document_snapshots.byte_len` for live docs in the
    /// workspace.
    pub storage_bytes: i64,
    /// Prettified form of `storage_bytes`, e.g. "12.3 MB".
    pub storage_bytes_human: String,
    /// Top 5 users ranked by number of docs owned in the workspace.
    pub top_contributors: Vec<TopContributor>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TopContributor {
    pub user_id: Uuid,
    pub display_name: String,
    pub document_count: i64,
}

// APPEND-ONLY anchor: bulk_documents_dto_v1
//
// Bulk-document operation bodies for the multi-select files page.
// The handlers (POST /v1/documents/bulk-trash, /bulk-restore,
// /bulk-move) all share the same input shape — a Vec<Uuid> capped
// at 200 — except for `bulk-move`, which also takes a target
// project_id (None = move to drafts). Skipped rows are counted
// separately so the UI can render a "12 trashed, 3 already in
// trash" toast without a follow-up GET.

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkDocumentIdsRequest {
    pub document_ids: Vec<Uuid>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkMoveRequest {
    pub document_ids: Vec<Uuid>,
    /// `None` moves every doc to drafts (`project_id IS NULL`).
    /// Otherwise the project must belong to the same workspace as
    /// each doc in the batch — mismatch rejects the whole batch.
    pub project_id: Option<Uuid>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkTrashResponse {
    pub trashed_count: i64,
    pub skipped_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkRestoreResponse {
    pub restored_count: i64,
    pub skipped_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkMoveResponse {
    pub moved_count: i64,
}

// --- /v1/workspaces/{id}/plan (dev-only plan override) --------------------
// APPEND-ONLY anchor: dev_plan_override_v1
//
// Backs `PATCH /v1/workspaces/{id}/plan`, a dev-only escape hatch for
// flipping a workspace's plan tier without going through Stripe.
// Gated by `DEV_ALLOW_PLAN_OVERRIDE=true` server-side so production
// deployments can't accidentally bypass billing. Lets the upgrade-
// flow UI + admin-overview reactions be tested before real billing
// lands. Valid plan values: `"free" | "starter" | "professional" |
// "team" | "enterprise"`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanOverrideRequest {
    pub plan: String,
}

// --- /v1/documents/{id}/assets ---------------------------------------------
// APPEND-ONLY anchor: doc_asset_upload_v1
//
// Returned by `POST /v1/documents/{id}/assets` — a content-addressed image
// upload bound to a specific document. The frontend uses this to back the
// paste-image / drag-drop handler in the viewer: stash the bytes server-side
// so the doc CRDT can reference a stable URL instead of inlining a giant
// base64 blob. `sha256` is the lowercase hex digest of the uploaded bytes,
// also embedded in the storage key so re-uploading identical bytes dedupes
// to a single object (`deduped=true` in that case).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentAssetUploadResponse {
    pub asset_url: String,
    /// Short-lived browser-readable URL for private S3-compatible buckets.
    /// Persist `asset_url`; use this URL only for immediate rendering.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub download_url: Option<String>,
    pub content_type: String,
    pub byte_size: i64,
    pub sha256: String,
    /// `true` when the SHA-keyed object already existed in S3 and the
    /// upload was skipped — the URL still points at the existing bytes.
    pub deduped: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResolveDocumentAssetsRequest {
    pub asset_urls: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResolvedDocumentAsset {
    /// Canonical non-expiring storage URL suitable for CRDT persistence.
    pub asset_url: String,
    /// Short-lived browser-readable URL regenerated for the current viewer.
    pub download_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResolveDocumentAssetsResponse {
    pub assets: Vec<ResolvedDocumentAsset>,
}

// --- /v1/me/password (M16+: logged-in self-serve password change) ---------
// APPEND-ONLY anchor: change_password_v1
//
// Distinct from the password-reset flow at `/v1/auth/password-reset/*`:
// here the user is already authenticated and proves possession of the
// CURRENT password before the new one is installed. Mirrors GitHub /
// Slack / Figma's "Change password" form in the security settings.
// Server returns 204 on success; 401 when `current_password` doesn't
// verify (same code path as login); 400 when `new_password` is too
// short or equals the current one.

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChangePasswordRequest {
    pub current_password: String,
    pub new_password: String,
}

// --- /v1/organizations/{id}/admin (org-level admin rollup) ----------------
// APPEND-ONLY anchor: org_admin_v1
//
// Mirrors the workspace-scoped admin endpoints (`/v1/workspaces/{id}/admin/*`)
// but aggregates over every workspace inside the organization. Access is
// gated by `organization_members.role` IN ('admin','owner'). All three
// endpoints return JSON; the workspaces list defines its own
// `OrgWorkspaceRow` for the workspace rollup so the workspace+org views
// can evolve independently.

/// Overview metrics rolled up across every workspace in the org.
/// `member_count` counts DISTINCT user IDs across all org workspaces
/// (a user belonging to two workspaces is counted once). `admin_count`
/// reflects org-level admins/owners — NOT the union of per-workspace
/// admins. `storage_bytes` sums `document_snapshots.byte_len` over
/// live docs in live workspaces. `storage_bytes_human` is a pre-formatted
/// short string (`"3.4 MB"`) the UI can render without a second round-trip.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrgOverviewResponse {
    pub organization_id: Uuid,
    pub organization_name: String,
    pub workspace_count: i64,
    pub member_count: i64,
    pub admin_count: i64,
    pub document_count: i64,
    pub storage_bytes: i64,
    pub storage_bytes_human: String,
}

/// One row of the `/v1/organizations/{id}/admin/workspaces` list.
/// `plan` is the workspace's billing tier (free / pro / team / …).
/// `member_count` is the raw count of `workspace_members` rows; we
/// don't dedupe across workspaces here — the overview endpoint owns
/// the distinct-user roll-up. `document_count` excludes soft-deleted
/// docs.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrgWorkspaceRow {
    pub id: Uuid,
    pub name: String,
    pub plan: String,
    pub member_count: i64,
    pub document_count: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrgWorkspacesListResponse {
    pub workspaces: Vec<OrgWorkspaceRow>,
}

// --- /v1/workspaces/{id}/transfer-owner ------------------------------------
// APPEND-ONLY anchor: workspace_transfer_owner_v1
//
// Body of `POST /v1/workspaces/{id}/transfer-owner`. Caller must be
// the current `owner` of the workspace. The target user must already
// be a workspace_member (any role) and must not currently be the owner.
// The handler performs the role swap (target → owner, caller → admin)
// in a single transaction and writes a `workspace.owner_transferred`
// audit row.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferOwnershipRequest {
    pub new_owner_user_id: Uuid,
}

// --- /v1/documents/bulk-purge ----------------------------------------------
// APPEND-ONLY anchor: bulk_purge_v1
//
// Response for `POST /v1/documents/bulk-purge`. Permanently hard-deletes
// every already-trashed document in the input batch that the caller
// owns. Reuses `BulkDocumentIdsRequest` for the body. Skipped rows
// (not found, not in trash, or not owned by caller) are counted
// separately so the UI can render a "12 purged, 3 skipped" toast
// without a follow-up GET. Hard cap of 200 docs per call, matching
// the sibling bulk-trash / bulk-restore / bulk-move endpoints.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkPurgeResponse {
    pub purged_count: i64,
    pub skipped_count: i64,
}

// --- /v1/workspaces/{id}/admin/activity-stats ------------------------------
// APPEND-ONLY anchor: admin_activity_stats_v1
//
// Backs `GET /v1/workspaces/{id}/admin/activity-stats`. Returns a 7-day
// rolling window of activity counts (docs created, members added, comments
// posted) keyed by calendar date, oldest first, including today. Always
// exactly 7 entries — days with zero activity show explicit zeros so the
// admin Dashboard chart axis stays stable.

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActivityDay {
    pub date: chrono::NaiveDate,
    pub docs_created: i64,
    pub members_added: i64,
    pub comments_posted: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActivityStatsResponse {
    pub days: Vec<ActivityDay>,
}

// --- /v1/workspaces/{id}/export --------------------------------------------
// APPEND-ONLY anchor: workspace_export_v1
//
// Response for `POST /v1/workspaces/{id}/export`. Returns a JSON dump of
// the workspace's settings, members, projects, and document metadata for
// backup / data-portability. Admin-only. `byte_size_estimate` on each
// document is the SUM of associated `document_snapshots.byte_len`.
// Includes archived projects and trashed documents so the export is a
// complete picture of the workspace at the moment of export.

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportedWorkspace {
    pub id: Uuid,
    pub name: String,
    pub plan: String,
    pub logo_url: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportedMember {
    pub user_id: Uuid,
    pub email: String,
    pub display_name: String,
    pub role: String,
    pub added_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportedProject {
    pub id: Uuid,
    pub name: String,
    pub archived_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportedDocument {
    pub id: Uuid,
    pub name: String,
    pub project_id: Option<Uuid>,
    pub owner_user_id: Uuid,
    pub thumbnail_url: Option<String>,
    pub byte_size_estimate: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub deleted_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceExportResponse {
    pub schema_version: i32,
    pub exported_at: DateTime<Utc>,
    pub workspace: ExportedWorkspace,
    pub members: Vec<ExportedMember>,
    pub projects: Vec<ExportedProject>,
    pub documents: Vec<ExportedDocument>,
}

// --- /v1/comments/{id}/reactions (emoji reactions on comments) ------------
// APPEND-ONLY anchor: comment_reactions_v1
//
// Backs the comment-reactions endpoints introduced alongside migration
// 0030. Reactions are per-(comment, user, emoji); the list-comments
// response inlines the aggregated tally under `CommentResponse.reactions`
// so the panel can render counts + the caller's own "me_reacted" highlight
// in one round trip. Add/remove use the composite PK as the upsert /
// delete target so retries are idempotent.

/// One entry in `CommentResponse.reactions`. `count` is the total
/// across every user that reacted with this emoji; `me_reacted` is
/// `true` when the requesting user appears in that set.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReactionCount {
    pub count: i32,
    pub me_reacted: bool,
}

/// Body of `POST /v1/comments/{id}/reactions`. The raw unicode
/// grapheme cluster goes here ("👍", "❤️", "🎉"). Server caps the
/// stored value at 16 chars to guard against pathological payloads.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddReactionRequest {
    pub emoji: String,
}

// === bulk_member_role_v1 ===
// Request/response DTOs for `POST /v1/workspaces/{id}/members/bulk-role`.
// Lets an admin promote or demote 5-10 members in one round-trip; the
// dedicated owner-transfer endpoint still owns owner moves, so "owner"
// is intentionally not a legal target role here.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkMemberRoleRequest {
    pub user_ids: Vec<Uuid>,
    pub role: String, // "viewer" | "editor" | "admin"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkMemberRoleResponse {
    pub updated_count: i64,
    pub skipped_count: i64,
}
// === /bulk_member_role_v1 ===

// === plan_limits_v1 ===
// Response DTO for `GET /v1/workspaces/{id}/admin/plan-limits`. Surfaces
// the static `PlanLimits` for the workspace's current plan alongside the
// live counts of consumed quota, so the admin UI can render badges like
// "free plan: 10 members / 3 projects / 5 docs each" without recomputing
// caps in the browser. Cap fields use `-1` to signal "unlimited" (i.e.
// the source struct stored `i32::MAX`); the frontend treats negative
// caps as "no limit", which is simpler than threading `Option<i32>`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanLimitsResponse {
    pub plan: String,
    pub plan_label: String,
    pub max_workspace_members: i32,
    pub max_projects_per_workspace: i32,
    pub max_documents_per_project: i32,
    pub max_workspaces_per_org: i32,
    pub current_member_count: i64,
    pub current_project_count: i64,
    pub current_document_count: i64,
}
// === /plan_limits_v1 ===

// === feature_flags_v1 ===
// Response DTO for `GET /v1/me/feature-flags`. Returns the merged
// effective feature flags for the caller so the frontend can decide
// which UI affordances to render without hard-coding the matrix on
// the client. Flags are mostly static booleans baked from build-time
// task ship status; a small number (org_admin, plan_override) are
// computed per-request. New flags should default to `false` until
// their backend impl ships, so the frontend can safely treat a
// missing key as "off".
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FeatureFlagsResponse {
    pub flags: std::collections::HashMap<String, bool>,
}
// === /feature_flags_v1 ===

// === unread_count_v1 ===
// Response DTO for `GET /v1/notifications/unread-count`. Tiny
// integer-only payload the bell badge polls without dragging the
// full notifications list across the wire each tick.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnreadCountResponse {
    pub unread_count: i64,
}
// === /unread_count_v1 ===

// === rate_limit_reset_v1 ===
// Response DTO for `DELETE /v1/admin/rate-limits` — a dev-only escape
// hatch that wipes every `rl.*` key in Redis so tasks 249 + 261's
// rate-limit window can be reset without waiting for the bucket to
// roll over naturally. Gated server-side by `DEV_ALLOW_PLAN_OVERRIDE`
// (same flag as the plan override; if you flip one for testing, you
// want both). `keys_deleted` reports the cumulative count returned by
// the batched DEL pages so callers can confirm the wipe actually
// touched something — 0 is a legitimate response when Redis has no
// matching keys yet.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResetRateLimitsResponse {
    pub keys_deleted: i64,
}
// === /rate_limit_reset_v1 ===

// === share_bulk_grant_v1 ===
// DTOs for `POST /v1/documents/{id}/share/bulk` — adds up to 50
// users as collaborators on a document in one transaction. Mirrors
// `UpsertShareRequest` per-row but skips self-shares and reports
// granted vs. updated counts so the UI can render "added 4 / updated
// 1 / skipped 0" instead of N round-trips through the single-share
// endpoint. `principal_type` is "user" only for now (matches the
// schema today); other values 400 so future principal kinds can be
// added without breaking the wire shape.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkShareRequest {
    pub grants: Vec<BulkShareGrant>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkShareGrant {
    pub principal_type: String,
    pub principal_id: Uuid,
    pub role: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkShareResponse {
    pub granted_count: i64,
    pub updated_count: i64,
    pub skipped_count: i64,
}
// === /share_bulk_grant_v1 ===

// === delete_read_notifs_v1 ===
// Response for `DELETE /v1/notifications/read` — number of rows
// actually purged so the UI can render "cleared N notifications"
// and skip a re-fetch when zero. i64 mirrors the `rows_affected`
// return shape used elsewhere in the API.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeleteReadNotificationsResponse {
    pub deleted_count: i64,
}
// === /delete_read_notifs_v1 ===

// === admin_dashboard_bundle_v1 ===
/// Single-shot bundle returned by
/// `GET /v1/workspaces/{id}/admin/dashboard` — collapses the four
/// admin Dashboard endpoints (overview + metrics + activity-stats +
/// plan-limits) into one response so the cold-load goes from 4
/// round-trips down to 1. Sub-queries fan out in parallel
/// server-side; the shape is the same data each dedicated endpoint
/// already returns so the frontend can reuse its existing parsers.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminDashboardResponse {
    pub overview: AdminOverviewResponse,
    pub metrics: WorkspaceMetricsResponse,
    pub activity_stats: ActivityStatsResponse,
    pub plan_limits: PlanLimitsResponse,
}
// === /admin_dashboard_bundle_v1 ===

// === doc_tags_v1 ===
// DTOs for the document-tag endpoints introduced with migration
// 0032. Users attach short lowercase labels ("wip", "review",
// "client-x") to a document; the labels are workspace-scoped and
// aggregated for the upcoming "filter docs by tag" UI.
//
// * `POST   /v1/documents/{id}/tags`           — body: AddTagRequest
// * `DELETE /v1/documents/{id}/tags/{tag}`     — empty body
// * `GET    /v1/workspaces/{id}/tags`          — WorkspaceTagsResponse

/// Body of `POST /v1/documents/{id}/tags`. The handler validates the
/// tag against a strict lowercase-alphanumeric / hyphen / underscore
/// rule and rejects anything else with 400.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddTagRequest {
    pub tag: String,
}

/// One row in `GET /v1/workspaces/{id}/tags`. `doc_count` is the
/// number of live (non-trashed) documents in the workspace that
/// carry the tag.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TagSummary {
    pub tag: String,
    pub doc_count: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceTagsResponse {
    pub tags: Vec<TagSummary>,
}
// === /doc_tags_v1 ===

// === bulk_invite_v1 ===
// `POST /v1/workspaces/{id}/invite-bulk` — admins paste a list of
// emails + a single role; the server categorizes each email into
// added (registered user, new member), already_members (registered
// user, existing member), pending_invites (unregistered email → row
// in workspace_invites), or skipped (empty/invalid/self).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkInviteRequest {
    pub emails: Vec<String>, // max 100, server-side dedup
    pub role: String,        // "viewer" | "editor" | "admin" (NOT owner)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkInviteResponse {
    pub added: i32,
    pub already_members: i32,
    pub pending_invites: i32,
    pub skipped: i32,
}
// === /bulk_invite_v1 ===

// === my_recent_activity_v1 ===
/// One row returned by `GET /v1/me/recent-activity` — the caller's
/// own last-50 actions across every workspace they're a member of.
/// Differs from `AuditLogEntry` in that the workspace name is
/// pre-joined (the response spans multiple workspaces, so the UI
/// can't get the name from context) and the actor is implicitly the
/// caller, so actor fields are omitted.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MyActivityEntry {
    pub workspace_id: Uuid,
    pub workspace_name: String,
    pub action: String,
    pub target_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MyRecentActivityResponse {
    pub entries: Vec<MyActivityEntry>,
}
// === /my_recent_activity_v1 ===

// === presence_summary_v1 ===
/// `GET /v1/workspaces/{id}/admin/presence` — quick admin stat of how
/// many workspace members are online right now / active in the last
/// 24h / active in the last 7d. Drives the admin Dashboard "presence"
/// badge so admins can eyeball engagement without paging through the
/// member list. Counts come from `users.last_seen_at`, which the auth
/// middleware updates on every authenticated request.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresenceSummaryResponse {
    pub total_members: i64,
    /// Members whose `last_seen_at` is within the last 60 seconds.
    pub online_now: i64,
    /// Members whose `last_seen_at` is within the last 24 hours.
    pub active_today: i64,
    /// Members whose `last_seen_at` is within the last 7 days.
    pub active_week: i64,
}
// === /presence_summary_v1 ===

// === my_stats_v1 ===
/// `GET /v1/me/stats` — caller's personal usage rollup powering the
/// profile/settings stats card. Counts span every workspace the user
/// belongs to plus their drafts (project-less docs). Storage is the
/// sum of snapshot bytes across docs they own and have not soft-deleted
/// — drafts included, since draft snapshots also live on object
/// storage. `member_since` mirrors `users.created_at` (the account
/// creation timestamp, not the first workspace join). `storage_bytes`
/// is the raw byte count so the UI can re-format; `storage_bytes_human`
/// is the pre-formatted KB/MB/GB string so the caller can render
/// without re-implementing the same formatting logic.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MyStatsResponse {
    pub workspaces_joined: i64,
    pub docs_owned: i64,
    pub drafts_owned: i64,
    pub comments_posted: i64,
    pub storage_bytes: i64,
    pub storage_bytes_human: String,
    pub member_since: DateTime<Utc>,
}
// === /my_stats_v1 ===

// === bulk_mark_read_v1 ===
/// Request for `POST /v1/notifications/bulk-read` — set of
/// notification ids to mark as read in a single call. The handler
/// only flips rows that still belong to the caller and are
/// currently unread, so re-sending an already-read id is a no-op
/// rather than an error.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkMarkReadRequest {
    pub ids: Vec<Uuid>,
}

/// Response shape — number of rows actually flipped from unread to
/// read so the UI can decrement the bell badge without a re-fetch.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkMarkReadResponse {
    pub updated_count: i64,
}
// === /bulk_mark_read_v1 ===

// === billing_v1 ===
/// Body of `POST /v1/billing/checkout` — admin opens a Stripe-hosted
/// checkout session for a workspace. The handler maps the requested
/// plan tier to a hardcoded Stripe Price ID (`STRIPE_PRICE_<TIER>`
/// env vars) and hands the session URL back to the frontend, which
/// then redirects the browser. Subscription lifecycle then drives
/// `workspaces.plan` via the webhook.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BillingCheckoutRequest {
    pub workspace_id: Uuid,
    /// Lower-case plan tier — one of `professional`, `team`,
    /// `enterprise`. Mapped server-side to the corresponding
    /// `STRIPE_PRICE_*` env var; unknown tiers return 400.
    pub plan: String,
    /// URL Stripe redirects the browser to after a successful
    /// checkout completes. Typically the admin Billing page.
    pub success_url: String,
    /// URL Stripe redirects the browser to when the user backs out.
    pub cancel_url: String,
    /// Number of seats to purchase. Maps to Stripe's
    /// `line_items[0][quantity]`. `None` / missing / 0 / negative
    /// is normalized to 1 server-side (legacy behavior — every
    /// existing client always meant "one seat").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seats: Option<i32>,
}

/// Response from `POST /v1/billing/checkout`. The frontend redirects
/// the browser to `checkout_url`; `session_id` is the Stripe
/// `cs_*` identifier kept for telemetry / debugging.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BillingCheckoutResponse {
    pub checkout_url: String,
    pub session_id: String,
}
// === /billing_v1 ===

// === stripe_portal_v1 ===
/// Body of `POST /v1/billing/customer-portal` — admin opens a
/// Stripe-hosted Customer Portal session so a workspace can
/// self-serve subscription / invoice management (update card,
/// download invoices, cancel). The workspace must already have a
/// `stripe_customers` row (i.e. they've completed checkout at least
/// once); the handler returns 400 otherwise. `STRIPE_SECRET_KEY`
/// unset degrades to 503 the same way the checkout endpoint does.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BillingPortalRequest {
    pub workspace_id: Uuid,
    /// URL Stripe redirects the browser back to when the user exits
    /// the portal. Typically the admin Billing page.
    pub return_url: String,
}

/// Response from `POST /v1/billing/customer-portal`. The frontend
/// redirects the browser to `portal_url`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BillingPortalResponse {
    pub portal_url: String,
}
// === /stripe_portal_v1 ===

// === groups_v1 ===
/// Workspace member groups + document-group ACL.
///
/// Admin-curated bundles of workspace members ("Design Team",
/// "Marketing", "External Contractors") that can be granted access
/// to a document in one shot. Each row in `workspace_groups` is
/// case-insensitively unique on `(workspace_id, name)`; the join
/// tables (`workspace_group_members`, `document_group_acl`) cascade
/// when the parent group is deleted.

/// One row from `GET /v1/workspaces/{id}/groups`. `member_count` is
/// computed once on the list query so the UI doesn't fan out an N+1
/// per-row count.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GroupEntry {
    pub id: Uuid,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub member_count: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GroupsListResponse {
    pub groups: Vec<GroupEntry>,
}

/// One row from `GET /v1/workspaces/{id}/groups/{group_id}` member
/// list. Joins `users` so display_name + email come back with the
/// row and the UI doesn't have to fan out per-member fetches.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GroupMemberEntry {
    pub user_id: Uuid,
    pub display_name: String,
    pub email: String,
    pub added_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GroupDetailResponse {
    pub group: GroupEntry,
    pub members: Vec<GroupMemberEntry>,
}

/// Body of `POST /v1/workspaces/{id}/groups`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateGroupRequest {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

/// Body of `PATCH /v1/workspaces/{id}/groups/{group_id}`. Both
/// fields optional so the caller can rename without re-sending the
/// description (and vice-versa).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UpdateGroupRequest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

/// Body of `POST /v1/workspaces/{id}/groups/{group_id}/members`.
/// Each `user_id` must already be a `workspace_members` row of the
/// owning workspace — the handler 400s if any id isn't a member.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddGroupMembersRequest {
    pub user_ids: Vec<Uuid>,
}

/// Body of `POST /v1/documents/{id}/share/groups` — grant a group
/// access to a document. `role` must be `"viewer"` or `"editor"`
/// (group ACL doesn't model owner/commenter for now).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GrantGroupAccessRequest {
    pub group_id: Uuid,
    pub role: String,
}
// === /groups_v1 ===

// === workspace_plugins_v1 ===
/// One installed third-party plugin row from `workspace_plugins`.
/// The plugin host app (`apps/plugin_app/`) fetches `manifest_url`,
/// validates it, and renders the manifest's `entry_html` inside a
/// sandbox iframe — the row itself is just bookkeeping the workspace
/// admin maintains. `permissions` mirrors the capability list the
/// manifest declared at install time so the UI can show "this plugin
/// can do X / Y" before the M16+ capability dispatcher actually gates
/// them.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginEntry {
    pub id: Uuid,
    pub name: String,
    pub manifest_url: String,
    pub version: String,
    pub enabled: bool,
    pub permissions: serde_json::Value,
    pub installed_at: DateTime<Utc>,
}

/// Response shape for `GET /v1/workspaces/{id}/plugins`. Ordered
/// newest-first so the most recently installed plugin sits at the
/// top of the admin Plugins panel.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginsListResponse {
    pub plugins: Vec<PluginEntry>,
}

/// Body for `POST /v1/workspaces/{id}/plugins`. Admin-only. The
/// handler trusts the manifest URL — actual fetch + validation
/// happens client-side in the plugin host app. `permissions` is
/// the capability list the admin saw and approved at install time;
/// stored verbatim as jsonb so future capability dispatch can
/// pattern-match without a migration.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallPluginRequest {
    pub name: String,
    pub manifest_url: String,
    pub version: String,
    #[serde(default)]
    pub permissions: serde_json::Value,
}

/// Body for `PATCH /v1/workspaces/{id}/plugins/{plugin_id}`. Only
/// the `enabled` toggle is patchable today — reinstall to change
/// the manifest URL or version.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UpdatePluginRequest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
}
// === /workspace_plugins_v1 ===

// === oauth_login_v1 ===
/// Query string for `GET /v1/auth/oauth/{provider}/callback`. The
/// IdP attaches `code` + `state` on success; on user-deny or scope
/// refusal it sends `error` (+ optional `error_description`) instead.
/// Carried here so SDK generators see the shape; the live handler
/// destructures via Axum's `Query` extractor.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct OAuthLoginCallbackQuery {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_description: Option<String>,
}

/// Shape of the URL fragment the callback redirect appends to
/// `/files/#...` after a successful third-party OAuth login. The
/// SPA fragment-parses this and stashes the tokens identically to
/// the password-login `TokenResponse`. Documented as a DTO so SDK
/// generators see the contract.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthLoginRedirectFragment {
    /// Constant `"oauth"` — lets the SPA branch on auth source
    /// (e.g. to suppress the post-signup welcome modal).
    pub auth: String,
    pub access_token: String,
    pub refresh_token: String,
    pub expires_in: i64,
}
// === /oauth_login_v1 ===

// === comment_revisions_v1 ===
// M0+: per-comment edit history. The PATCH /v1/comments/{id} handler
// inserts the CURRENT body into `comment_revisions` BEFORE
// overwriting it, so the first edit captures the "as-authored"
// snapshot and each subsequent edit chains another row. The viewer
// fetches this list via GET /v1/comments/{id}/history to render an
// "edited" trail (who, when, what was there before).

/// One historical body snapshot for a comment. `id` is a UUIDv7
/// minted at insert time; `body` is the *prior* body (i.e. the
/// content the comment carried just before the edit that produced
/// this row). `edited_by_display_name` is best-effort JOINed from
/// the `users` table — `None` when the editor was deleted via the
/// FK cascade.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentRevisionEntry {
    pub id: Uuid,
    pub body: String,
    pub edited_by: Uuid,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub edited_by_display_name: Option<String>,
    pub edited_at: DateTime<Utc>,
}

/// Response body for `GET /v1/comments/{id}/history`. Revisions are
/// ordered oldest-first so a viewer rendering a chronological trail
/// can iterate in-order; the live (current) comment body is NOT
/// included here — fetch it via `GET /v1/comments/{id}`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentHistoryResponse {
    pub revisions: Vec<CommentRevisionEntry>,
}
// === /comment_revisions_v1 ===

// === workspace_clone_v1 ===
// Owner-only fast path to spin up a sibling workspace from an
// existing one — copies the project list and (optionally) the
// member roster, but NEVER copies documents. The new workspace
// always lands on the `free` plan regardless of the source's
// plan, so the operation can't be used to bypass billing.

/// Body of `POST /v1/workspaces/{id}/clone`. `name` is the human
/// label for the new workspace; `include_members` and
/// `include_projects` are toggles the client surfaces in the
/// confirmation modal. Both default to false in JSON so an empty
/// body (or one that pre-dates the toggles) clones the bare
/// workspace + owner-only membership.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceCloneRequest {
    /// Name of the new workspace.
    pub name: String,
    /// When true, copy every non-owner member row from the source
    /// (the caller is already added as owner of the new workspace,
    /// so the source owner is skipped).
    #[serde(default)]
    pub include_members: bool,
    /// When true, copy each project's `name` into the new workspace
    /// (no documents are moved or duplicated).
    #[serde(default)]
    pub include_projects: bool,
}

/// Response body for `POST /v1/workspaces/{id}/clone`. `workspace`
/// is the freshly-created row in the same shape `GET
/// /v1/workspaces/{id}` returns; the two counters echo how much
/// of the roster + project list was carried over so the
/// confirmation toast can show "Cloned: 4 members, 7 projects".
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceCloneResponse {
    pub workspace: WorkspaceResponse,
    pub members_copied: i32,
    pub projects_copied: i32,
}
// === /workspace_clone_v1 ===

// === oauth_unlink_v1 ===
// M16+: `DELETE /v1/me/oauth/{provider}` removes a Google/GitHub
// identity link from the caller's user. The handler returns 204 on
// success and rejects with 400 when the user has no `password_hash`
// AND the requested link is their last login method (otherwise the
// account would be unreachable). The `MeResponse.linked_oauth_providers`
// array (added under the existing `MeResponse` DTO block) carries the
// current set of links so the Settings page can render an unlink row
// per provider without an extra round-trip.
//
// No request body. No response body beyond the 204. Carried here as
// an explicit anchor so SDK generators see the endpoint exists and
// future extensions (e.g. dry-run "would this be the last method?"
// preview) land in one obvious place.
// === /oauth_unlink_v1 ===

// === doc_fork_v1 ===
// `POST /v1/documents/{id}/fork` — sibling of `/duplicate`, but the
// new row records the source via `forked_from_document_id` and is
// allowed to land in a DIFFERENT workspace/project (duplicate is
// pinned to the source workspace). Body is fully optional: every
// field defaults from the source row when absent so the common
// "fork into the same place with a "(Fork)" suffix" case is a
// zero-body POST.
//
// Auth: viewer+ on the source doc, editor+ on the target workspace.
// The latest `document_snapshots` row is copied by metadata only
// (same s3_key) — the bytes stay content-addressed in S3, no copy.
// Returns 201 + the new DocumentResponse (with `forked_from_document_id`
// populated so the client can render the lineage chip immediately).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ForkDocumentRequest {
    /// Target workspace for the new row. Defaults to the source's
    /// workspace_id. Caller must have editor+ on whichever workspace
    /// the fork ultimately lands in.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_workspace_id: Option<Uuid>,
    /// Target project for the new row. Defaults to the source's
    /// project_id (which itself may be NULL — i.e. a drafts fork).
    /// Must belong to `target_workspace_id` if both are set.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_project_id: Option<Uuid>,
    /// New document name. Defaults to "<source.name> (Fork)" when
    /// absent or whitespace-only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}
// === /doc_fork_v1 ===

// === doc_transfer_v1 ===
// `POST /v1/documents/{id}/transfer` — move a document from one
// workspace to another (and optionally a project inside it). Sibling
// of `/fork` and `/duplicate` but a true MOVE: the row keeps its id
// while `workspace_id` / `project_id` flip to the target. Owner +
// admin on BOTH source and target workspaces; rejected if the
// target_workspace equals the source, if the target_project lives
// in a different workspace, or if the owner is not already a member
// of the target workspace (the API doesn't auto-add memberships).
//
// All per-user and per-group ACLs on the document are cleared as
// part of the move because the new workspace's member pool is
// different — carrying a stale grant across workspaces would either
// reference users who aren't in the new workspace or accidentally
// extend access to people who shouldn't see the file. Two audit rows
// (`document.transferred_out` on source, `document.transferred_in`
// on target) carry `direction=out/in, peer={other_ws_id}` notes.
// Counter: `figma_document_transferred_total`. Returns the updated
// DocumentResponse.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferDocumentRequest {
    /// Workspace the document should move into. Must differ from the
    /// source workspace; caller must have admin+ on this workspace.
    pub target_workspace_id: Uuid,
    /// Optional project within `target_workspace_id`. When absent the
    /// document lands in drafts (`project_id IS NULL`). When present,
    /// it must belong to `target_workspace_id` or the request 400s.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_project_id: Option<Uuid>,
}
// === /doc_transfer_v1 ===

// === webhooks_v1 ===
// Admin-only outbound webhook registry. Each row carries a target URL
// + HMAC signing secret + a list of audit-event kinds (or the `'*'`
// wildcard) the row subscribes to. Firing is handled by the separate
// realtime webhook task; these DTOs cover the CRUD surface admins use
// to register / list / patch / delete subscriptions.
//
// `secret` is generated server-side at create-time (32 random bytes,
// hex-encoded → 64 hex chars) and returned ONCE in
// `WebhookCreateResponse.secret`. Subsequent list responses redact it
// — to rotate, the admin must delete the row and re-create it. This
// mirrors the personal-access-token UX so admins are conditioned to
// stash the secret immediately.
//
// `last_fired_at`, `last_status`, and `fail_count` are bookkeeping the
// firing-side worker maintains so the admin UI can render "delivered
// 2m ago, 200 OK, 0 failures" without a separate audit table.

/// One registered webhook row from `workspace_webhooks`. The signing
/// `secret` is INTENTIONALLY absent — list/patch responses redact it
/// so it can never be retrieved after the one-shot create response.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookEntry {
    pub id: Uuid,
    pub url: String,
    pub events: Vec<String>,
    pub enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_fired_at: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_status: Option<i32>,
    pub fail_count: i32,
    pub created_at: DateTime<Utc>,
}

/// Response body for `GET /v1/workspaces/{id}/webhooks`. Ordered
/// newest-first so the most recently registered webhook sits at the
/// top of the admin Webhooks panel.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhooksListResponse {
    pub webhooks: Vec<WebhookEntry>,
}

/// Body for `POST /v1/workspaces/{id}/webhooks`. `events` defaults to
/// `["*"]` (wildcard — fire on every audit event) when absent; an
/// empty list is rejected because a webhook with no subscriptions is
/// almost certainly a misconfiguration.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookCreateRequest {
    pub url: String,
    #[serde(default)]
    pub events: Option<Vec<String>>,
}

/// Response body for `POST /v1/workspaces/{id}/webhooks`. Carries the
/// freshly-minted `secret` exactly ONCE — subsequent list responses
/// redact it so the admin must stash it now or rotate. Distinct DTO
/// from `WebhookEntry` so consumers can't accidentally serialize the
/// secret into a list response.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookCreateResponse {
    pub webhook: WebhookEntry,
    /// 64-char hex-encoded HMAC-SHA256 signing secret (32 random
    /// bytes). The firing-side worker uses this to compute the
    /// `X-Figma-Signature: sha256=<hex>` header on each delivery.
    pub secret: String,
}

/// Body for `PATCH /v1/workspaces/{id}/webhooks/{webhook_id}`. Every
/// field is optional; passing none returns 400 so the client doesn't
/// silently no-op. `secret` is NOT patchable — rotate by delete +
/// re-create.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct WebhookUpdateRequest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub events: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
}
// === /webhooks_v1 ===

// === my_comments_v1 ===
/// One row in the response from `GET /v1/me/comments` — the caller's
/// own most recent comments across every doc they can still see.
/// Differs from the per-doc comment shape in that the owning
/// document's name and workspace are pre-joined (the response spans
/// multiple docs / workspaces, so the UI can't get them from
/// context). `body` is truncated to 200 chars server-side for the
/// list view; the full body lives behind the per-comment GET.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MyCommentEntry {
    pub id: Uuid,
    pub document_id: Uuid,
    pub document_name: String,
    pub workspace_id: Uuid,
    pub body: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MyCommentsResponse {
    pub comments: Vec<MyCommentEntry>,
}

// === workspace_restore_v1 ===
//
// DTOs for `POST /v1/workspaces/restore`. Accepts a backup-dump JSON
// blob (produced by `figma-cli backup-dump`, validated by
// `figma-cli validate-backup`) and creates a fresh workspace from it.
// Restores structural metadata only — members, projects, and document
// stubs — never document bytes / snapshots. The caller becomes the
// owner of the new workspace regardless of who owned the source.

/// Body of `POST /v1/workspaces/restore`. The `backup` field carries
/// the parsed JSON from a backup-dump file; the handler re-runs the
/// same structural validation as `figma-cli validate-backup` before
/// touching the database.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceRestoreRequest {
    pub backup: serde_json::Value,
}

/// Per-section row counts from a successful restore. Lets the caller
/// confirm the dump landed in PG without having to re-list the new
/// workspace's contents.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RestoredCounts {
    pub members: i32,
    pub projects: i32,
    pub documents: i32,
}

/// Response from `POST /v1/workspaces/restore`. `skipped_users`
/// carries the email / display-name of any backup-side member whose
/// `user_id` no longer exists in the `users` table (their account
/// was deleted between when the dump was taken and when it was
/// restored); the row is skipped rather than failing the restore.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceRestoreResponse {
    pub workspace: WorkspaceResponse,
    pub restored_counts: RestoredCounts,
    pub skipped_users: Vec<String>,
}
// === /workspace_restore_v1 ===
// === /my_comments_v1 ===
