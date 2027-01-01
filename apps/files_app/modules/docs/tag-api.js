// Scoped organization and tag catalog requests belong to the typed filters feature.
function refreshOrganizations() { return window.FigmigFilesReact.refreshCollectionOrganizations(); }

// Local capability actions are owned and fenced by the typed preferences feature.
function handleEnableLocalFonts() { return window.FigmigFilesReact.enableSettingsFonts(); }
function handleDisableLocalFonts() { return window.FigmigFilesReact.disableSettingsFonts(); }

function fetchTotpStatus() { return window.FigmigFilesReact.loadSettingsResource('totp'); }
function handleConfirmTwoFactor(code) { return window.FigmigFilesReact.confirmSettingsTotp(code); }
function handleCancelTwoFactor() { window.FigmigFilesReact.clearSettingsSecrets(); renderProfileModalLayer(); }
function loadConnectedApps() { return window.FigmigFilesReact.loadSettingsResource('apps'); }
function handleRevokeConnectedApp(id) { return window.FigmigFilesReact.revokeSettingsResource('apps', id); }

function relativeFutureTime(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const delta = Math.max(0, t - Date.now()) / 1000;
  const fmt = (n, unit) => `in ${n} ${unit}${n === 1 ? '' : 's'}`;
  if (delta < 60) return fmt(Math.floor(delta), 'second');
  if (delta < 3600) return fmt(Math.floor(delta / 60), 'minute');
  if (delta < 86400) return fmt(Math.floor(delta / 3600), 'hour');
  if (delta < 86400 * 30) return fmt(Math.floor(delta / 86400), 'day');
  if (delta < 86400 * 365) return fmt(Math.floor(delta / (86400 * 30)), 'month');
  return fmt(Math.floor(delta / (86400 * 365)), 'year');
}

function loadSecurityTokens() { return window.FigmigFilesReact.loadSettingsResource('tokens'); }
function handleRevokeToken(id) { return window.FigmigFilesReact.revokeSettingsResource('tokens', id); }
function loadSecuritySessions() { return window.FigmigFilesReact.loadSettingsResource('sessions'); }

/// Server-side session revoke + tab credential clear + redirect.
/// `replace` so the user can't back-button into the logged-in
/// session that's now invalid.
async function performLogout() {
  const capture = window.FigmigFilesReact.captureFilesSession();
  const auth = readStoredAuth();
  const active = activeAccount();
  // An invite handoff belongs to the identity that initiated it. Never carry
  // the bearer token into another account or a later login after logout.
  clearPendingInviteToken();
  window.FigmigFilesReact.stopNotifications();
  window.FigmigFilesReact.stopSettingsPreferences?.();
  // Best-effort: even if the server call fails, we still want to
  // wipe local state and bounce to /login. A 401/network error
  // here means the token was already invalid; nothing to do
  // server-side.
  if (auth?.access_token) {
    try {
      await fetch(`${FIGMA_API_BASE}/v1/auth/session`, {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          'Authorization': `Bearer ${auth.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
    } catch (_err) { /* swallow — local cleanup still runs */ }
  }
  // M14.x: if the user has additional accounts stashed, just pop
  // the current one and switch to the next so they land on /files
  // as another identity instead of being kicked to /login.
  if (!window.FigmigFilesReact.isFilesSessionCurrent(capture)) return;
  const accounts = loadAccounts();
  if (active && accounts.length > 1) {
    if (!removeAccountById(accountIdentityKey(activeAccount() || active), capture)) return;
    // saveAccounts inside removeAccountById already mirrored the
    // newly-active entry into AUTH_STORAGE_KEY. Reload so the
    // chrome + doc list refresh for the new identity.
    window.location.replace(`${window.location.pathname}#recently-viewed`);
    window.location.reload();
    return;
  }
  if (!clearStoredAuth(capture)) return;
  window.location.replace(FIGMA_LOGIN_PATH);
}

// M14.x: swap to a different stored account. Mirrors the entry's
// tokens into AUTH_STORAGE_KEY then reloads so the whole app
// rehydrates for the new identity.
function switchToAccount(userId) {
  window.FigmigFilesReact.stopNotifications();
  window.FigmigFilesReact.stopSettingsPreferences?.();
  clearPendingInviteToken();
  if (setActiveAccountId(userId)) window.location.reload();
}

/// Format a "1 hour ago" style string from an ISO timestamp.
/// Mimics the look of the original hardcoded `"Edited 1 year ago"`
/// strings the static seed used.
function relativeTime(iso) { return window.FigmigFilesReact.formatDocumentTime(iso); }
function documentToCard(doc) { return window.FigmigFilesReact.toCollectionCard(doc, starredDocIds.has(doc.id)); }

/// First-workspace pick. The sidebar's workspace switcher isn't
/// hydrated from `/v1/workspaces`, then kept in sync with the
/// visible workspace switcher.
///
/// Named `apiWorkspaceId` rather than `activeWorkspaceId` to
/// distinguish the API UUID from the currently selected menu row.
// apiWorkspaceId is a read-only alias of the typed session context.

/// Re-fetch documents based on the currently active sidebar
/// route + search query. Wired from:
///   - bootstrap
///   - workspace switch
///   - route change (sidebar click)
///   - search input (debounced)
function loadDocsForActiveRoute() { return window.FigmigFilesReact.loadDocumentCollection(); }

/// When set, lists docs filtered to this project id under the
/// Recents route. Cleared via the "Back to all projects" banner
/// or by switching to Drafts/Trash.
// projectCreateMenuOpen is a derived menu-carrier alias.
let projectFavoriteActive = false;
// Per-user starred project ids, hydrated from /v1/me/project-stars
// on bootstrap. Drives the project-detail favorite button + any
// future grid-card heart fill state.
let starredProjectIds = new Set();
