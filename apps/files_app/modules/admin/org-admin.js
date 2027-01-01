// Organization administration has one React/Zustand data and UI owner.
// The classic runtime supplies only its authenticated transport and route shell.
function findOrgById(orgId) {
  if (!orgId) return null;
  return (apiOrganizations || []).find((o) => o && o.id === orgId) || null;
}

window.FigmigFilesReact.connectOrganizationAdmin({
  request: (url, init) => authFetch(url, init),
  identity() {
    const auth = readStoredAuthRaw();
    return auth?.access_token ? `${accountIdentityKey(activeAccount())}:${accessTokenSubject(auth.access_token) || auth.access_token}` : '';
  },
});
window.FigmigFilesReact.connectWorkspaceActivity({
  request: (url, init) => authFetch(url, init),
  workspace: () => apiWorkspaceId || '',
  identity() {
    const auth = readStoredAuthRaw();
    return auth?.access_token ? `${accountIdentityKey(activeAccount())}:${accessTokenSubject(auth.access_token) || auth.access_token}` : '';
  },
});
window.FigmigFilesReact.connectWorkspaceDashboard({
  request: (url, init) => authFetch(url, init),
  identity() {
    const auth = readStoredAuthRaw();
    return auth?.access_token ? `${accountIdentityKey(activeAccount())}:${accessTokenSubject(auth.access_token) || auth.access_token}` : '';
  },
  workspace() {
    const workspace = currentWorkspace();
    return { id: apiWorkspaceId || '', label: workspace.label, initial: workspace.initial || '', logoUrl: (apiWorkspaces || []).find(item => item.id === apiWorkspaceId)?.logo_url || '' };
  },
  notify: message => showToast(message),
  membersChanged(id) {
    window.FigmigFilesReact.invalidateWorkspaceSettings(id);
    window.FigmigFilesReact.invalidateWorkspacePeople(id);
    void invalidateMembersCache(id);
    window.FigmigFilesReact.invalidateWorkspaceBilling(id);
  },
}, {
  addSeats: (trigger, overview) => openAddSeatsModal(trigger, overview),
  manageSeats: trigger => openManageSeatsModal(trigger),
  editAvatar: () => window.FigmigFilesReact.openWorkspaceLogoPicker(),
  viewUsage() { window.FigmigFilesReact.setBillingView('ai-credits'); setAdminPage('billing'); },
});
window.FigmigFilesReact.connectWorkspaceBilling({
  request: (url, init) => authFetch(url, init),
  identity() {
    const auth = readStoredAuthRaw();
    return auth?.access_token ? `${accountIdentityKey(activeAccount())}:${accessTokenSubject(auth.access_token) || auth.access_token}` : '';
  },
  workspace: () => ({ id: apiWorkspaceId || '', label: currentWorkspace().label }),
  route: () => `${activePageRoute}/${activeAdminPage}`,
  notify: message => showToast(message),
  modalChanged: () => syncBodyModalState(),
}, {
  upgrade: trigger => openUpgradeModal(trigger),
  people() { window.FigmigFilesReact.setPeopleTab('people'); setAdminPage('people'); },
});
window.FigmigFilesReact.connectWorkspaceRegistry({
  request: (url, init) => authFetch(url, init),
  identity() {
    const auth = readStoredAuthRaw();
    return auth?.access_token ? `${accountIdentityKey(activeAccount())}:${accessTokenSubject(auth.access_token) || auth.access_token}` : '';
  },
  workspace: () => ({ id: apiWorkspaceId || '', role: (apiWorkspaces || []).find(item => item.id === apiWorkspaceId)?.your_role || '' }),
  notify: message => showToast(message),
  confirmRemove: name => showAppConfirmModal(`Uninstall ${name}? This removes it for everyone in the workspace.`, { title: 'Uninstall plugin?', confirmLabel: 'Uninstall', tone: 'danger' }),
  cancelConfirmation: () => window.FigmigFilesReact.dismissDialog(),
});
window.FigmigFilesReact.connectWorkspaceContent({
  request: (url, init) => authFetch(url, init),
  identity() {
    const auth = readStoredAuthRaw();
    return auth?.access_token ? `${accountIdentityKey(activeAccount())}:${accessTokenSubject(auth.access_token) || auth.access_token}` : '';
  },
  workspace: () => ({ id: apiWorkspaceId || '', label: currentWorkspace().label }),
});
window.FigmigFilesReact.connectWorkspaceSettings({
  request: (url, init) => authFetch(url, init),
  identity() {
    const auth = readStoredAuthRaw();
    return auth?.access_token ? `${accountIdentityKey(activeAccount())}:${accessTokenSubject(auth.access_token) || auth.access_token}` : '';
  },
  workspace() {
    const workspace = (apiWorkspaces || []).find(item => item.id === apiWorkspaceId);
    return { id: apiWorkspaceId || '', name: workspace?.name || currentWorkspace().label, plan: workspace?.plan || '', logo_url: workspace?.logo_url || null, your_role: workspace?.your_role || '' };
  },
  route: () => `${activePageRoute}/${activeAdminPage}`,
  notify: message => showToast(message),
  changed(profile) {
    window.FigmigFilesReact.updateFilesWorkspace(profile);
    window.FigmigFilesReact.invalidateWorkspaceDashboard(profile.id);
    window.FigmigFilesReact.invalidateWorkspaceBilling(profile.id);
    rebuildWorkspaceMenuFromApi(); syncWorkspaceRow(); renderCards();
  },
}, {
  upgrade: trigger => openUpgradeModal(trigger),
  addSeats: (trigger, overview) => openAddSeatsModal(trigger, overview),
  portal: () => { void window.FigmigFilesReact.openBillingPortal(); },
});
window.FigmigFilesReact.connectWorkspacePeople({
  request: (url, init) => authFetch(url, init),
  identity() { const auth = readStoredAuthRaw(); return auth?.access_token ? `${accountIdentityKey(activeAccount())}:${accessTokenSubject(auth.access_token) || auth.access_token}` : ''; },
  workspace() { const ws = (apiWorkspaces || []).find(item => item.id === apiWorkspaceId); return { id: apiWorkspaceId || '', name: ws?.name || currentWorkspace().label, role: ws?.your_role || '', userId: currentUserId || accessTokenSubject(readStoredAuthRaw()?.access_token) || activeAccount()?.user_id || '' }; },
  notify: message => showToast(message),
  modalChanged: () => syncBodyModalState(),
  confirm: (title, message, label) => showAppConfirmModal(message, { title, confirmLabel: label, tone: 'danger' }),
  cancelConfirmation: () => window.FigmigFilesReact.dismissDialog(),
  membersChanged(id) { void invalidateMembersCache(id); window.FigmigFilesReact.invalidateWorkspaceDashboard(id); window.FigmigFilesReact.invalidateWorkspaceBilling(id); window.FigmigFilesReact.invalidateWorkspaceSettings(id); },
  profileChanged(profile) { window.FigmigFilesReact.updateFilesWorkspace(profile); rebuildWorkspaceMenuFromApi(); syncWorkspaceRow(); renderCards(); },
}, { invite: trigger => openAllProjectsShareModal(trigger), manage: trigger => openManageSeatsModal(trigger) });
function orgAdminRoute() { const state = window.FigmigFilesReact.getFilesNavigation(); return { id: state.orgId, tab: state.orgTab }; }
function isValidOrgAdminTab(value) { return window.FigmigFilesReact.isOrganizationTab(value); }

function renderFilesLoadingSkeleton() {
  const rows = [
    ['74%', '44%'],
    ['52%', '38%'],
    ['48%', '40%'],
    ['70%', '45%'],
    ['62%', '36%'],
    ['46%', '39%'],
    ['58%', '37%'],
    ['55%', '42%'],
  ];
  return `
    <div class="visually-hidden" role="status" aria-live="polite">Loading files</div>
    ${rows.map(([titleWidth, metaWidth]) => `
      <article class="files-skeleton-card" aria-hidden="true">
        <div class="files-skeleton-thumb"></div>
        <div class="files-skeleton-meta">
          <span class="files-skeleton-icon"></span>
          <span class="files-skeleton-copy">
            <span class="files-skeleton-line files-skeleton-line--title" style="--files-skeleton-title-width:${titleWidth}"></span>
            <span class="files-skeleton-line files-skeleton-line--meta" style="--files-skeleton-meta-width:${metaWidth}"></span>
          </span>
        </div>
        <span class="files-skeleton-line files-skeleton-actions"></span>
      </article>
    `).join("")}
  `;
}

function setAdminPage(pageId) { window.FigmigFilesReact.navigateAdminPage(pageId); }

function emptyStateText() {
  if (!apiWorkspaceId) {
    return 'Create your first workspace, then choose New Design file to start designing.';
  }
  switch (activePageRoute) {
    case 'admin':
      return '';
    case 'drafts':
      return 'No drafts yet. Files without a project show up here.';
    case 'trash':
      return 'Trash is empty.';
    default:
      if (activeFilesTab === 'shared-files') {
        return "Nothing shared with you yet. When someone invites you to a file, it shows up here.";
      }
      if (activeFilesTab === 'shared-projects') {
        return "No shared projects yet. Shared projects appear here once teammates invite you.";
      }
      if (activeProjectFilterId) {
        const proj = apiProjects.find((p) => p.id === activeProjectFilterId);
        return `No files in ${proj ? escapeHtml(proj.name) : 'this project'} yet.`;
      }
      if (activeSearchQuery) {
        return `No files match "${escapeHtml(activeSearchQuery)}".`;
      }
      return 'No files yet. Use the Import button to bring one in.';
  }
}

/// Switch to the Recents view filtered to a single project.
function selectProjectFilter(projectId) { window.FigmigFilesReact.navigateProject(projectId); }

/// M14.x: route `/files/#invite=fmwi_xxx` fragments through preview +
/// accept. Runs lazily (no-op when the param is absent), waits
/// for the auth gate, and shows a confirm modal so the user
/// understands what workspace they're about to join.
async function maybeHandleInviteToken() {
  const params = new URLSearchParams(window.location.search);
  const legacyUrlToken = params.get('invite') || params.get('token') || '';
  const fragment = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
  const urlToken = fragment.get('invite') || '';

  // Query-string token links are intentionally rejected. Strip them without
  // reading them into the handoff so old links cannot reintroduce edge logs.
  if (legacyUrlToken) {
    params.delete('invite');
    params.delete('token');
    const next = params.toString() ? `?${params.toString()}` : '';
    try {
      window.history.replaceState({}, '', `${window.location.pathname}${next}${window.location.hash}`);
    } catch (_err) { /* swallow */ }
    clearPendingInviteToken();
    showToast('This invite link format is no longer accepted. Request a new link.');
    return;
  }

  // Fragments never reach the edge. Strip the credential immediately and move
  // it into a short-lived tab handoff before async work or login navigation.
  if (urlToken) {
    fragment.delete('invite');
    const nextFragment = fragment.toString();
    try {
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${window.location.search}${nextFragment ? `#${nextFragment}` : ''}`,
      );
    } catch (_err) { /* swallow */ }
    if (!storePendingInviteToken(urlToken)) {
      clearPendingInviteToken();
      showToast('Invite link is invalid or could not be stored securely.');
      return;
    }
  }

  // Authentication happens before preview/confirmation. On the first visit,
  // bootstrap may already be redirecting; redirectToLogin sanitizes its return
  // path and the session-scoped record survives only within this tab.
  if (!hasPendingInviteToken()) return;
  try {
    if (!(readStoredAuth() || await ensureStoredAuth())) {
      if (urlToken) redirectToLogin();
      return;
    }
  } catch (_err) {
    // Bootstrap may retire the same expired session while this handoff waits
    // on shared recovery. That cancellation must not escape a background task.
    return;
  }

  // One-shot consumption happens before any network request. Every later
  // success, cancellation, or error leaves no browser-side bearer material.
  const token = consumePendingInviteToken();
  if (!token) return;

  try {
    // Preview remains a public API endpoint, but the files app waits until an
    // account is selected so the subsequent accept is bound to that identity.
    let preview;
    try {
      const resp = await fetch(`${FIGMA_API_BASE}/v1/invites/inspect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (!resp.ok) {
        if (resp.status === 404) {
          showToast('Invite link is invalid or expired.');
        } else {
          showToast(`Invite preview failed (${resp.status}).`);
        }
        return;
      }
      preview = await resp.json();
    } catch (err) {
      showToast(err?.message || 'Invite preview failed.');
      return;
    }

    // Confirm with the user before joining — a malicious link
    // shouldn't auto-promote them silently.
    const accept = await showAppConfirmModal(
      `Join workspace “${preview.workspace_name}” as ${preview.role}?\n` +
      `Invited by ${preview.invited_by_display_name}.`,
    );
    if (!accept) return;

    try {
      const resp = await authFetch('/v1/invites/accept', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      if (!resp.ok) {
        let detail = '';
        try { detail = (await resp.json())?.message || ''; } catch (_) {}
        throw new Error(detail || `accept ${resp.status}`);
      }
      showToast(`Joined ${preview.workspace_name}`);
      // Refresh the workspace list so the sidebar shows the new one.
      if (typeof bootstrapFromApi === 'function') {
        void bootstrapFromApi();
      } else {
        window.location.reload();
      }
    } catch (err) {
      showToast(err?.message || 'Could not accept invite.');
    }
  } finally {
    clearPendingInviteToken();
  }
}

async function bootstrapFromApi() { return window.FigmigFilesReact.bootstrapFilesContext(); }

// Typed session context owns bootstrap generations, membership publication and
// both workspace ids. Existing feature hosts consume one coherent snapshot.
window.FigmigFilesReact.connectFilesContext({
  session: {
    capture: () => window.FigmigFilesReact.captureFilesSession(),
    isCurrent: ticket => window.FigmigFilesReact.isFilesSessionCurrent(ticket),
    subscribe: listener => window.FigmigFilesReact.subscribeFilesSession(listener),
  },
  ensureAuth: () => ensureStoredAuth(), redirect: () => redirectToLogin(),
  migrateAccount: () => maybeMigrateLegacyAuth(),
  hydratePreferences: () => hydrateUiPrefsFromServer(), preferences: () => loadUiPrefs(),
  applyPreferences(prefs) {
    window.FigmigFilesReact.hydrateCollectionFilters(prefs);
    window.FigmigFilesReact.hydrateFilesNavigationPreference(prefs.pageRoute);
    if (window.FigmigFilesReact.hydrateCollectionViewMode(prefs.viewMode)) renderCards();
  },
  ensureAssets: () => ensureJobAssetSession(),
  request: (path, init) => authFetch(path, init),
  captureProfile: () => window.FigmigFilesReact.captureSettingsAccountProfile(),
  profile(me, ticket) {
    if (window.FigmigFilesReact.hydrateSettingsAccountProfile(me, ticket)) syncProfileChrome();
    window.FigmigFilesReact.hydrateSettingsPreferences?.(me);
  },
  backfill: (me, ticket) => window.FigmigFilesReact.backfillFilesSessionAccount(me, ticket),
  loadStars: id => loadStarsForUser(id), loadProjectStars: id => loadProjectStarsForUser(id),
  publishStars(documents, projects) { starredDocIds = documents; starredProjectIds = projects; },
  search: () => window.location.search,
  consumeWorkspaceSearch() {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('workspace')) return;
    params.delete('workspace');
    const search = params.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`);
  },
  saveWorkspace: id => saveUiPref('workspaceId', id),
  persistWorkspace: id => window.FigmigFilesReact.persistFilesUiPreference('workspaceId', id),
  workspacesChanged: () => rebuildWorkspaceMenuFromApi(),
  activating(id, reason) {
    if (reason !== 'bootstrap') {
      window.FigmigFilesReact.resetCollectionWorkspaceFilters();
      window.FigmigFilesReact.clearFileSelection(false);
      if (reason === 'user') window.FigmigFilesReact.leaveWorkspacePeople();
      else {
        window.FigmigFilesReact.replaceCollectionCards([]);
        window.FigmigFilesReact.clearProjectNavigationFilter();
      }
      syncTagFilterLabel();
    }
    syncWorkspaceRow();
    if (reason === 'user') {
      closeFloatingMenu(); workspaceTeamButton?.focus({ preventScroll: true });
    }
    if ((reason === 'create' || reason === 'leave') && activePageRoute === 'project') {
      setPageRoute('all-projects'); return false;
    }
    return !!id;
  },
  loadDocuments: () => loadDocsForActiveRoute(), projects: () => { void refreshProjectsForActiveWorkspace(); },
  starredSidebar: () => renderStarredSidebarList(), organizations: () => { void refreshOrganizations(); },
  notifications: () => window.FigmigFilesReact.startNotifications(),
  stopNotifications: () => window.FigmigFilesReact.stopNotifications(),
  syncNotificationSources: () => window.FigmigFilesReact.syncNotificationSources(),
  empty(reason) {
    syncSidebarPlanState(); window.FigmigFilesReact.replaceCollectionCards([]); setFilesRouteLoading(false); renderCards();
    if (reason === 'bootstrap') showToast('Create your first workspace to start designing.');
  },
  failed(error) {
    console.error('files_app: bootstrap failed', error);
    window.FigmigFilesReact.replaceCollectionCards([]); setFilesRouteLoading(false); renderCards();
  },
  retired() {
    window.FigmigFilesReact.closeFilesMenus();
    window.FigmigFilesReact.syncSettingsAccount?.();
    window.FigmigFilesReact.stopSettingsPreferences?.();
    // Retire private catalog labels and queued search before publishing chrome.
    window.FigmigFilesReact.syncCollectionFilters();
    window.FigmigFilesReact.syncProjectCollection();
    rebuildWorkspaceMenuFromApi(); syncWorkspaceRow();
    syncProfileChrome(); renderStarredSidebarList();
    window.FigmigFilesReact.replaceCollectionCards([]); window.FigmigFilesReact.clearFileSelection(false);
    setFilesRouteLoading(false); renderCards();
  },
  warn: (message, error) => console.warn(message, error),
});

// Synthetic Trash role is an explicit localhost QA override; production data
// and request state are owned by the project collection feature.
let projectTrashFixtureRole = "";
