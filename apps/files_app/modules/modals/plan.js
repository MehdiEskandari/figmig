// Typed presentation boundary. React owns gate rendering, focus and dismissal.
function openPlanGate(context = {}) {
  const returnFocus = filesModalReturnFocus(context.returnFocus);
  closeContextMenu();
  closeFloatingMenu();
  window.FigmigFilesReact.showPlanGate({ reason: context.reason === 'role' ? 'role' : 'quota', workspaceName: context.workspaceName }, returnFocus);
}
function closePlanGate() {
  window.FigmigFilesReact.closePlanGate();
}

window.FigmigFilesReact.connectFileCreation({
  scope() {
    const workspace = apiWorkspaces.find(row => row.id === apiWorkspaceId);
    return { identity: settingsFormIdentity(), workspaceId: apiWorkspaceId || '', route: activePageRoute,
      view: JSON.stringify([window.location.hash, activeAdminPage, activeFilesTab, activeProjectDetailId, activeProjectFilterId, activeOrgFilterId, activeTagFilter, activeSearchQuery.trim()]), role: workspace?.your_role || '', workspaceName: workspace?.name || '' };
  },
  converterBase: () => FIGMA_CONVERTER_BASE,
  request: (url, init) => authFetch(url, init, { handlePlanLimit: false }),
  token: async refresh => refresh ? refreshAccessToken() : readStoredAuth()?.access_token || await refreshAccessToken(),
  expired() { clearStoredAuth(); redirectToLogin({ reason: 'expired' }); },
  ensureAssetSession: () => ensureJobAssetSession(),
  createWorkspace: () => handleCreateWorkspace(), cancelWorkspace: () => window.FigmigFilesReact.closeWorkspaceLifecycle({ restoreFocus: false }),
  gate(reason, scope, opener) { openPlanGate({ reason, workspaceName: scope.workspaceName, returnFocus: opener }); },
  created(document) { void invalidateDocumentsCache(document.workspaceId); window.location.assign(`${FIGMA_VIEWER_PATH}?doc=${encodeURIComponent(document.id)}`); },
  notify: message => showToast(message),
});
function handleNewDesignFileClick() { return window.FigmigFilesReact.createDesignFile(filesModalReturnFocus()); }

/// Sync the Design pill's enabled state from the current
/// workspace's `your_role`. Viewers get a tooltip + grayed-out
/// look so they don't click into a dead-end.
/// Toggle plan-tier-specific sidebar chrome.
///
/// Free / Starter:
///   - "See what's included" link visible
///   - "You're running out of files" upgrade card visible
///   - Admin sidebar link hidden
///
/// Pro / Professional / Team / Org / Enterprise:
///   - Both upgrade widgets hidden (no nag)
///   - Admin sidebar link visible (gear-icon row above Starred)
function syncSidebarPlanState() {
  const ws = apiWorkspaces.find((w) => w.id === apiWorkspaceId);
  const paid = isPaidPlan(ws?.plan);
  const nudge = FigmaFilesContextWorkflow.freePlanUpgradeNudge({
    hasWorkspace: !!ws?.id, paid, documentCount: ws?.document_count,
  });
  window.FigmigFilesReact.updateSidebar({ plan: {
    showUpgrade: !!ws?.id && !paid, showAdmin: !!ws?.id && paid,
    nudgeHidden: nudge.hidden, nudgeMessage: nudge.message || '',
  } });
}

function syncDesignPillState() {
  const ws = apiWorkspaces.find((w) => w.id === apiWorkspaceId);
  const role = ws?.your_role || '';
  const canCreate = activePageRoute === 'drafts' || !role || ['editor', 'admin', 'owner'].includes(role);
  window.FigmigFilesReact.updateToolbar({
    canCreateDesign: canCreate,
    createDesignTitle: canCreate ? '' : `Viewers can't create files in ${ws?.name || 'this workspace'}.`,
  });
}

function isProfileModalOpen() {
  return window.FigmigFilesReact.isWorkspaceLifecycleOpen() || window.FigmigFilesReact.isWorkspaceDialogOpen() || window.FigmigFilesReact.isProjectActionOpen() || window.FigmigFilesReact.isPeopleDialogOpen() || window.FigmigFilesReact.isBillingInvoiceOpen() || window.FigmigFilesReact.isSeatDialogOpen() || window.FigmigFilesReact.isAvatarEditorOpen() || window.FigmigFilesReact.isSettingsPanelOpen() || window.FigmigFilesReact.isSettingsFormOpen() || window.FigmigFilesReact.isDialogOpen() || Boolean(profileModalLayer && !profileModalLayer.hidden);
}

function syncBodyModalState() {
  document.body.classList.toggle("has-files-modal", isUpgradeModalOpen() || isProfileModalOpen() || window.FigmigFilesReact.isSharingOpen() || window.FigmigFilesReact.isProjectSettingsOpen() || window.FigmigFilesReact.isFileActionDialogOpen() || Boolean(profileModalLayer?.querySelector(".admin-invite-modal-layer")));
}

function syncUpgradeTriggerState(isExpanded) {
  window.FigmigFilesReact.updateSidebar({ upgradeExpanded: isExpanded });
  upgradeTriggerButtons.forEach((button) => {
    button.setAttribute("aria-expanded", isExpanded ? "true" : "false");
  });
}

// The upgrade dialog owns its plan, quantity, requests and focus in React/Zustand.
window.FigmigFilesReact.connectUpgradeDialog({
  request: (url, init) => authFetch(url, init),
  scope(workspaceId = apiWorkspaceId) {
    const ws = apiWorkspaces.find(row => row.id === workspaceId);
    return { workspaceId: workspaceId || '', navigationWorkspaceId: apiWorkspaceId || '', identity: settingsFormIdentity(), name: ws?.name || '', role: ws?.your_role || '', plan: ws?.plan || '' };
  },
  modalChanged(open) { syncBodyModalState(); syncUpgradeTriggerState(open); },
});
function openUpgradeModal(triggerButton, options = {}) {
  const trigger = filesModalReturnFocus(triggerButton);
  closeContextMenu(); closeFloatingMenu();
  window.FigmigFilesReact.showUpgradeDialog(trigger, options.plan, options.workspaceId);
}
function closeUpgradeModal(options = {}) { window.FigmigFilesReact.closeUpgradeDialog(options); }
function isUpgradeModalOpen() { return window.FigmigFilesReact.isUpgradeDialogOpen(); }
function applyInitialUpgradeModalState() {
  if (runtimeParams.get('upgradeModal') === '1') openUpgradeModal(null, { plan: runtimeParams.get('upgradePlan') });
}

function applyInitialProfileModalState() {
  if (runtimeParams.get("profileModal") !== "1") {
    return;
  }
  openProfileModal(null, { tab: runtimeParams.get("profileTab") });
}

function communityProfileUrl(handle) {
  return `${window.location.origin}/files/community.html?handle=${encodeURIComponent(handle)}`;
}
function loadCommunityProfile() { return window.FigmigFilesReact.loadSettingsResource('community'); }
function settingsFormIdentity() {
  const session = window.FigmigFilesReact.filesSessionSnapshot();
  return session.authenticated ? `${session.epoch}:${session.identity}` : '';
}
window.FigmigFilesReact.connectSettingsAccount({
  identity: settingsFormIdentity,
  request: (url, init) => authFetch(url, init),
  notify: message => showToast(message),
  changed: () => renderProfileModalLayer(),
  profileChanged(profile) {
    window.FigmigFilesReact.backfillFilesSessionAccount({ id: profile.user_id, email: profile.email, display_name: profile.name, avatar_url: profile.avatar }, window.FigmigFilesReact.captureFilesSession());
    syncProfileChrome();
  },
  confirm: (message, options) => showAppConfirmModal(message, options),
  prompt: (message, initial, options) => showAppPromptModal(message, initial, options),
  deleted() {
    const ticket = window.FigmigFilesReact.captureFilesSession();
    window.FigmigFilesReact.stopNotifications();
    window.FigmigFilesReact.stopSettingsPreferences?.();
    clearPendingInviteToken();
    if (!clearStoredAuth(ticket)) return;
    showToast('Account deleted'); window.location.replace(FIGMA_LOGIN_PATH);
  },
});

// The compatibility boundary receives completed values only. React owns form
// drafts, validation, requests, pending/error state and request cancellation.
window.FigmigFilesReact.connectSettingsForm({
  request: (url, init) => authFetch(url, init),
  identity: settingsFormIdentity,
  modalChanged: () => syncBodyModalState(),
  external: action => handleProfileModalAction(action),
  commit: result => window.FigmigFilesReact.acceptSettingsFormResult(result),
  dismissed(kind, reason) {
    if (reason === 'identity') {
      window.FigmigFilesReact.closeSettingsPanel({ restoreFocus: false });
      syncBodyModalState();
      showToast('Your account changed. Reopen Settings to continue.');
      return;
    }
    const tab = kind === 'community' ? 'community' : kind === 'email' ? 'account' : 'security';
    renderProfileModalLayer();
    window.FigmigFilesReact.resumeSettingsPanel(tab, `[data-settings-tab="${tab}"]`);
  },
});

function openSettingsSubdialog(kind, options = {}) {
  if (!['community', 'password', 'two-factor', 'token', 'email'].includes(kind) || !profileModalLayer) return;
  window.FigmigFilesReact.suspendSettingsPanel();
  window.FigmigFilesReact.showSettingsForm({ kind, identity: settingsFormIdentity(), email: accountProfile.email || '', twoFactorAction: options.action === 'disable' ? 'disable' : 'enable' });
}

function closeSettingsSubdialog(options = {}) {
  return window.FigmigFilesReact.closeSettingsForm({ force: options.force === true });
}

// M13.22: parse a User-Agent string into OS / Browser labels for
// the session table. Not exhaustive — we just want something
// readable so the user can tell their devices apart.
function parseUserAgent(ua) {
  const s = String(ua || '');
  let os = 'Unknown OS';
  if (/Mac OS X/i.test(s)) os = 'macOS';
  else if (/Windows/i.test(s)) os = 'Windows';
  else if (/iPhone|iPad/i.test(s)) os = 'iOS';
  else if (/Android/i.test(s)) os = 'Android';
  else if (/Linux/i.test(s)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//.test(s)) browser = 'Edge';
  else if (/OPR\//.test(s)) browser = 'Opera';
  else if (/Chrome\//.test(s) && !/Edg\/|OPR\//.test(s)) browser = 'Chrome';
  else if (/Firefox\//.test(s)) browser = 'Firefox';
  else if (/Safari\//.test(s) && !/Chrome\//.test(s)) browser = 'Safari';
  return { os, browser };
}

function sessionToRow(s, currentId) {
  const { os, browser } = parseUserAgent(s.user_agent);
  const isCurrent = s.id === currentId || s.is_current === true;
  return {
    id: s.id,
    current: isCurrent,
    location: s.last_seen_ip ? 'Unknown location' : 'Unknown location',
    provider: 'unknown',
    ip: s.last_seen_ip || '—',
    os,
    browser,
    lastAccessed: 'Active now',
    created: `Created ${relativeTime(s.created_at).replace(/^Edited\s+/, '')}`,
  };
}

function settingsPanelSnapshot() {
  const preferences = window.FigmigFilesReact.settingsPreferencesSnapshot();
  const toggle = key => {
    const pref = NOTIFICATION_PREF_TOGGLE_KEYS[key];
    return pref ? (notificationPrefsState.prefs[pref] ?? true) : Boolean(settingsState[key]);
  };
  return {
    identity: settingsFormIdentity(),
    saveError: preferences.saveError || preferences.prefsError,
    saving: preferences.busy,
    account: { name: accountProfile.name, email: accountProfile.email, role: accountProfile.role || '', language: languageLabelFor(accountProfile.language),
      avatar: userAvatarModel({ avatar_url: accountProfile.avatar, display_name: accountProfile.name, email: accountProfile.email, user_id: accountProfile.user_id }) },
    theme: activeThemeMode, localFontsEnabled: localFontsState.enabled, browserNotificationsLabel: browserNotificationsLabel(),
    toggles: Object.fromEntries(['enhanceContrast', 'emailNotifications', 'activityDigests', 'productTips'].map(key => [key, toggle(key)])),
    preferences: { ...settingsState.notificationPreferences },
    community: { profile: communityProfileState.profile ? { handle: communityProfileState.profile.handle, url: communityProfileUrl(communityProfileState.profile.handle) } : null,
      loaded: communityProfileState.loaded, loading: communityProfileState.loading, error: communityProfileState.error },
    security: { error: totpState.error, tokensError: securityState.tokensError, appsError: securityState.connectedAppsError, pending: window.FigmigFilesReact.settingsAccountSnapshot().pending,
      enabled: totpState.enabled, setupSecret: totpState.setupSecret, setupQr: totpState.setupQr, confirming: totpState.busy,
      sessionsLoading: securityState.sessionsLoading, sessionsError: securityState.sessionsError || '', sessions: (securityState.sessions || []).map(row => sessionToRow(row, currentSessionId)),
      tokensLoading: securityState.tokensLoading, tokensLoaded: securityState.tokensLoaded, secret: securityState.lastMintedSecret,
      tokens: (securityState.tokens || []).map(token => ({ id: token.id, name: token.name,
        secondary: token.token_prefix + '…' + (token.expires_at ? ' · expires ' + relativeFutureTime(token.expires_at) : ' · never expires'),
        lastUsed: token.last_used_at ? 'Used ' + relativeTime(token.last_used_at).replace(/^Edited\s+/, '') : 'Never used' })),
      appsLoading: securityState.connectedAppsLoading, appsLoaded: securityState.connectedAppsLoaded,
      apps: (securityState.connectedApps || []).map(app => ({ id: app.authorization_id, name: app.app_name, logo: app.app_logo_url || '', homepage: app.app_homepage_url || '',
        scopes: (app.scopes || []).join(', '), lastUsed: app.last_used_at ? 'Used ' + relativeTime(app.last_used_at).replace(/^Edited\s+/, '') : 'Never used' })),
    },
  };
}

function renderProfileModalLayer(focusSelector, options = {}) {
  if (!window.FigmigFilesReact.isSettingsPanelOpen()) return;
  window.FigmigFilesReact.updateSettingsPanel(settingsPanelSnapshot(), focusSelector);
}

function loadSettingsPanelTab(tab) {
  window.FigmigFilesReact.clearSettingsSecrets();
  if (tab === 'community') void loadCommunityProfile();
  if (tab === 'notifications') void window.FigmigFilesReact.loadSettingsPreferences();
  if (tab === 'security') {
    void loadSecuritySessions(); void loadSecurityTokens(); void loadConnectedApps();
    void fetchTotpStatus().then(() => renderProfileModalLayer());
  }
  renderProfileModalLayer();
}

window.FigmigFilesReact.connectSettingsPanel({
  action: (action, opener) => handleProfileModalAction(action, opener),
  tabChanged: loadSettingsPanelTab,
  modalChanged: syncBodyModalState,
  closed() {
    window.FigmigFilesReact.clearSettingsSecrets();
    window.FigmigFilesReact.leaveSettingsPreferencesPanel?.();
  },
  toggle(key, value) {
    window.FigmigFilesReact.toggleSettingsPreference(key, value);
  },
  choose(group, value) {
    window.FigmigFilesReact.chooseSettingsPreference(group, value);
  },
  theme(mode) { selectThemeMode(mode); renderProfileModalLayer(); },
  async confirmCode(code) { await handleConfirmTwoFactor(code); return totpState.enabled; },
});

// Resolve the persistent opener before a menu is unmounted. A menu item itself
// cannot receive focus after the settings/dialog lifecycle has closed it.
function filesModalReturnFocus(trigger) {
  const target = trigger instanceof HTMLElement ? trigger : document.activeElement;
  if (floatingMenu?.contains(target) && openFloatingMenuKind) {
    return document.querySelector(`[data-floating-panel="${CSS.escape(openFloatingMenuKind)}"], [data-filter-menu="${CSS.escape(openFloatingMenuKind)}"]`)
      || allProjectsTitleMenuButton;
  }
  if (contextMenu?.contains(target)) return contextMenuReturnFocus;
  return target instanceof HTMLElement ? target : null;
}

// Child dialogs have their own host. Suspend React settings without unmounting;
// legacy admin parents retain their detached nodes until the child closes.
let appDialogReturnContext = null;
function showFilesAppDialog(request, options = {}) {
  if (!appDialogReturnContext) {
    appDialogReturnContext = {
      nodes: profileModalLayer?.querySelector('.files-settings-modal-shell') ? Array.from(profileModalLayer.childNodes) : null,
      reactSettings: window.FigmigFilesReact.isSettingsPanelOpen(),
      returnFocus: filesModalReturnFocus(options.returnFocus),
      restoreFocus: true,
    };
    if (appDialogReturnContext.reactSettings) window.FigmigFilesReact.suspendSettingsPanel();
    if (profileModalLayer) {
      profileModalLayer.replaceChildren();
      profileModalLayer.hidden = true;
      profileModalLayer.setAttribute('data-dialog-suspended', '');
    }
  }
  const context = appDialogReturnContext;
  closeContextMenu();
  closeFloatingMenu();
  const result = window.FigmigFilesReact.showDialog(request);
  syncBodyModalState();
  return result.then((value) => {
    // A replacement dialog cancels the old promise but retains this one parent
    // snapshot until the last dialog closes. No pending operation is orphaned.
    if (!window.FigmigFilesReact.isDialogOpen() && appDialogReturnContext === context) {
      appDialogReturnContext = null;
      if (profileModalLayer) {
        profileModalLayer.replaceChildren(...(context.nodes || []));
        profileModalLayer.hidden = !context.nodes;
        profileModalLayer.removeAttribute('data-dialog-suspended');
      }
      if (context.reactSettings) window.FigmigFilesReact.resumeSettingsPanel();
      syncBodyModalState();
      if (context.restoreFocus && context.returnFocus?.isConnected) context.returnFocus.focus({ preventScroll: true });
    }
    return value;
  });
}

function showAppAlertModal(message, options = {}) {
  void showFilesAppDialog({ kind: 'alert', title: options.title || 'Something went wrong', message: String(message), actionLabel: options.actionLabel || 'OK' }, options);
}

function closeAppAlertModal(options = {}) {
  if (options.restoreFocus === false && appDialogReturnContext) appDialogReturnContext.restoreFocus = false;
  window.FigmigFilesReact.dismissDialog('alert');
}

function showAppConfirmModal(message, options = {}) {
  return showFilesAppDialog({
    kind: 'confirm', message: String(message), title: options.title || 'Are you sure?',
    confirmLabel: options.confirmLabel || 'Confirm', cancelLabel: options.cancelLabel || 'Cancel',
    tone: options.tone === 'danger' ? 'danger' : 'primary', initialFocus: options.initialFocus === 'cancel' ? 'cancel' : 'confirm',
  }, options).then((value) => value === true);
}

function showAppPromptModal(message, defaultValue = '', options = {}) {
  return showFilesAppDialog({
    kind: 'prompt', message: String(message), title: options.title || String(message).split('\n')[0] || 'Enter value',
    confirmLabel: options.confirmLabel || 'Save', cancelLabel: options.cancelLabel || 'Cancel',
    inputLabel: options.inputLabel || String(message), initialValue: String(defaultValue || ''),
    validate: typeof options.validate === 'function' ? options.validate : undefined,
  }, options).then((value) => typeof value === 'string' ? value : null);
}

function openProfileModal(triggerButton, options = {}) {
  const opener = filesModalReturnFocus(triggerButton);
  closeContextMenu(); closeFloatingMenu();
  window.FigmigFilesReact.showSettingsPanel(settingsPanelSnapshot(), { tab: options.tab, variant: options.variant, opener });
}

function closeProfileModal(options = {}) {
  if (window.FigmigFilesReact.isProjectActionOpen()) { window.FigmigFilesReact.closeProjectAction(options); return; }
  if (window.FigmigFilesReact.isPeopleDialogOpen()) { window.FigmigFilesReact.closePeopleDialog(); return; }
  if (window.FigmigFilesReact.isAvatarEditorOpen()) { window.FigmigFilesReact.closeAvatarEditor(options.force === true); return; }
  if (window.FigmigFilesReact.isSettingsFormOpen()) { closeSettingsSubdialog(options); return; }
  if (window.FigmigFilesReact.isDialogOpen()) {
    if (options.restoreFocus === false && appDialogReturnContext) appDialogReturnContext.restoreFocus = false;
    window.FigmigFilesReact.dismissDialog(); return;
  }
  if (window.FigmigFilesReact.isWorkspaceLifecycleOpen()) { window.FigmigFilesReact.closeWorkspaceLifecycle(options); return; }
  if (window.FigmigFilesReact.isWorkspaceDialogOpen()) { window.FigmigFilesReact.closeWorkspaceDialog(options); return; }
  if (window.FigmigFilesReact.isSeatDialogOpen()) { window.FigmigFilesReact.closeSeatDialog(options); return; }
  if (window.FigmigFilesReact.isSettingsPanelOpen()) { window.FigmigFilesReact.closeSettingsPanel(options); return; }
  if (!profileModalLayer || profileModalLayer.hidden) return;
  profileModalLayer.hidden = true; profileModalLayer.replaceChildren();
  syncBodyModalState();
}



function browserNotificationsLabel() { return window.FigmigFilesReact.settingsPreferencesSnapshot().browserLabel; }
function handleEnableBrowserNotifications() { return window.FigmigFilesReact.enableSettingsBrowserNotifications(); }

const LANGUAGE_OPTIONS = [
  { code: 'en', label: 'English' },
  { code: 'fa', label: 'فارسی (Persian)' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'es', label: 'Español' },
  { code: 'ja', label: '日本語' },
  { code: 'zh', label: '中文' },
];
function languageLabelFor(code) {
  const found = LANGUAGE_OPTIONS.find((o) => o.code === code);
  return found ? found.label : (code || 'English');
}

function handleDeleteAccount() { return window.FigmigFilesReact.deleteSettingsAccount(); }
function handleRevokeSession(id) { return window.FigmigFilesReact.revokeSettingsResource('sessions', id); }
function handleEditProfileRole() { return window.FigmigFilesReact.editSettingsAccount('role'); }
function handleEditProfileLanguage() { return window.FigmigFilesReact.editSettingsAccount('language'); }
function handleEditProfileName() { return window.FigmigFilesReact.editSettingsAccount('name'); }

function handleEditProfileEmail() { openSettingsSubdialog('email'); }

window.FigmigFilesReact.connectAvatarEditor({
  request: (url, init) => authFetch(url, init),
  identity: settingsFormIdentity,
  available: () => window.FigmigFilesReact.isSettingsPanelOpen(),
  opened: () => window.FigmigFilesReact.suspendSettingsPanel(),
  modalChanged: syncBodyModalState,
  error: message => showToast(message),
  commit(profile) {
    window.FigmigFilesReact.acceptSettingsAccountProfile({ id: profile.id, display_name: profile.name || accountProfile.name, avatar_url: profile.url });
    showToast('Avatar updated');
  },
  dismissed(reason) {
    if (reason === 'identity') {
      window.FigmigFilesReact.closeSettingsPanel({ restoreFocus: false });
      showToast('Your account changed. Reopen Settings to continue.');
      return;
    }
    window.FigmigFilesReact.resumeSettingsPanel();
  },
});

function handleProfileModalAction(action, sourceEl) {
  if (action === 'retry-settings') { void window.FigmigFilesReact.retrySettingsPreferences(); return; }
  if (action === 'retry-security') {
    for (const resource of ['totp', 'sessions', 'tokens', 'apps']) void window.FigmigFilesReact.loadSettingsResource(resource, true);
    return;
  }
  if (action === "change-name") {
    handleEditProfileName();
    return;
  }
  if (action === "edit-avatar") {
    window.FigmigFilesReact.showAvatarEditor(sourceEl || document.activeElement);
    return;
  }
  if (action === "change-email") {
    void handleEditProfileEmail();
    return;
  }
  if (action === "change-role") {
    handleEditProfileRole();
    return;
  }
  if (action === "change-language") {
    handleEditProfileLanguage();
    return;
  }
  if (action === "sign-out-session") {
    const sessionId = sourceEl?.getAttribute('data-session-id');
    if (!sessionId) {
      showToast('Could not identify session to sign out');
      return;
    }
    void handleRevokeSession(sessionId);
    return;
  }
  if (action === "generate-token") {
    openSettingsSubdialog("token");
    return;
  }
  if (action === "revoke-token") {
    const tokenId = sourceEl?.getAttribute('data-token-id');
    void handleRevokeToken(tokenId);
    return;
  }
  if (action === "revoke-app") {
    const authzId = sourceEl?.getAttribute('data-authz-id');
    void handleRevokeConnectedApp(authzId);
    return;
  }
  if (action === "enable-browser-notifications") {
    void handleEnableBrowserNotifications();
    return;
  }
  if (action === "use-local-fonts") {
    void handleEnableLocalFonts();
    return;
  }
  if (action === "refresh-local-fonts") {
    void window.FigmigFilesReact.enableSettingsFonts();
    return;
  }
  if (action === "disable-local-fonts") {
    handleDisableLocalFonts();
    return;
  }
  if (action === "delete-account") {
    void handleDeleteAccount();
    return;
  }
  if (action === "enable-two-factor") {
    openSettingsSubdialog("two-factor");
    return;
  }
  if (action === "disable-two-factor") {
    openSettingsSubdialog('two-factor', { action: 'disable' });
    return;
  }
  if (action === "cancel-two-factor") {
    handleCancelTwoFactor();
    return;
  }
  if (action === "change-password") {
    openSettingsSubdialog("password");
    return;
  }
  if (action === "retry-community") { void loadCommunityProfile(); return; }
  if (action === "claim-handle") {
    openSettingsSubdialog("community");
    return;
  }
  if (action === "enable-libraries") {
    window.FigmigFilesReact.toggleSettingsPreference('draftsLibraries', !settingsState.draftsLibraries);
    showToast(settingsState.draftsLibraries ? "Libraries enabled" : "Libraries disabled");
    return;
  }
  if (action === "view-plans") {
    closeProfileModal({ restoreFocus: false });
    openUpgradeModal(sourceEl);
    return;
  }
  if (["your-spaces", "learn-closed-captions", "privacy-policy", "community-guidelines"].includes(action)) {
    window.open("/design/assets/help.html#workspace", "_blank", "noopener,noreferrer");
    return;
  }
  if (action === "forgot-password") {
    window.open(`${FIGMA_LOGIN_PATH}?mode=forgot-password`, "_blank", "noopener,noreferrer");
    return;
  }
  const messages = {
    "edit-avatar": "Opened avatar editing",
    "change-name": "Opened name settings",
    "change-role": "Opened role settings",
    "change-language": "Opened language selector",
    "use-local-fonts": "Opened local fonts installer",
    "delete-account": "Opened account deletion flow",
    "claim-handle": "Opened community handle claim flow",
    "enable-browser-notifications": "Opened browser notification permissions",
    "enable-two-factor": "Opened two-factor authentication setup",
    "sign-out-session": "Signed out session preview",
    "generate-token": "Prepared a new personal access token",
    "revoke-token": "Revoked local token preview",
    "revoke-app": "Revoked connected app preview"
  };
  showToast(messages[action] || compactText(action));
}



function accountMenuItems() {
  return [
    { id: "theme", label: "Theme", icon: "theme", chevron: true, submenu: "theme" },
    { id: "settings", label: "Settings", icon: "settings" },
    { id: "desktop-app", label: "Get desktop app", icon: "download" },
    ...(COMMUNITY_ENABLED
      ? [
          { separator: true },
          { id: "community-profile", label: "Create a community profile", sublabel: accountProfile.email, avatar: true, tall: true },
        ]
      : []),
    { separator: true },
    { id: "add-account", label: "Add account", icon: "plus" },
    { separator: true },
    { id: "log-out", label: "Log out", icon: "logout" }
  ];
}

function currentWorkspace() {
  return workspaceMenuItems.find((item) => item.id === activeWorkspaceId)
    || workspaceMenuItems[0]
    || {
      id: "",
      label: "Workspace",
      initial: "",
      avatarBg: "#383838",
      avatarColor: "#fff",
      planLabel: "Free",
      planTone: "free",
    };
}

function activePageTitle() {
  switch (activePageRoute) {
    case 'all-projects': return currentWorkspace().label;
    case 'project':      return currentProjectName();
    case 'drafts':       return 'Drafts';
    case 'trash':        return 'Trash';
    case 'admin':        return 'Admin';
    case 'org-admin':    return (findOrgById(orgAdminRoute().id)?.name) || 'Organization admin';
    default:             return 'Recents';
  }
}

function themeModeLabel(mode) {
  return accountThemeItems.find((item) => item.id === mode)?.label || "System theme";
}

function syncWorkspaceRow() {
  window.FigmigFilesReact.syncFileMetadata();
  window.FigmigFilesReact.syncFileCreation();
  window.FigmigFilesReact.syncFileOrder();
  window.FigmigFilesReact.syncWorkspaceLifecycle();
  window.FigmigFilesReact.syncProjectCommands();
  window.FigmigFilesReact.syncProjectSettings();
  window.FigmigFilesReact.syncWorkspaceDialog();
  window.FigmigFilesReact.syncProjectAction();
  window.FigmigFilesReact.syncUpgradeDialog();
  const workspace = currentWorkspace();
  // Keep the Design pill's enabled state in sync with the active
  // workspace's role — disables it for viewers so they don't
  // click into a 403.
  if (typeof syncDesignPillState === 'function') {
    try { syncDesignPillState(); } catch (_) { /* defensive */ }
  }
  // Flip the upgrade-card / Admin-link visibility from the active
  // workspace's plan (Free vs Professional+).
  if (typeof syncSidebarPlanState === 'function') {
    try { syncSidebarPlanState(); } catch (_) { /* defensive */ }
  }
  const wsApi = apiWorkspaces.find((w) => w.id === apiWorkspaceId);
  window.FigmigFilesReact.updateSidebar({ workspace: {
    ...workspace, logoUrl: wsApi?.logo_url || '',
  } });
  window.FigmigFilesReact.updateToolbar({ workspace: {
    initial: workspace.initial || '?', background: workspace.avatarBg || 'rgb(102, 119, 153)', color: workspace.avatarColor || '#fff',
  } });
  syncAdminSidebarChrome();
  syncPageChrome();
}

function syncWorkspaceButtonState() {
  window.FigmigFilesReact.updateSidebar({ menu: openFloatingMenuKind });
}

function renderWorkspacePopover() {
  if (!floatingMenu) return;
  window.FigmigFilesReact.renderFloatingMenu(floatingMenu, {
    type: 'workspace', selected: activeWorkspaceId, canRequestSeat: ['viewer', 'editor'].includes((apiWorkspaces || []).find(item => item.id === apiWorkspaceId)?.your_role), workspaces: workspaceMenuItems.map((item) => ({ ...item })),
    organizations: (Array.isArray(apiOrganizations) ? apiOrganizations : []).map((org) => ({
      id: org.id || '', name: org.name || 'Organization', initial: String(org.name || 'Organization').trim().charAt(0).toUpperCase() || 'O',
    })),
  });
}

function findCard(cardId) {
  return fileCards.find((card) => card.id === cardId) || null;
}

function showToast(message, options = {}) {
  window.FigmigFilesReact.showToast({ message: String(message), sticky: !!options.sticky, durationMs: options.durationMs });
}

window.FigmigFilesReact.connectMenuCarriers({
  contextMenu, floatingMenu, pageTitle: pageTitleNode,
  renderFloating: kind => renderFloatingMenuKind(kind),
  changed(kind) {
    window.FigmigFilesReact.updateToolbar({ menu: kind });
    window.FigmigFilesReact.updateCollectionControls({ menu: kind });
    window.FigmigFilesReact.updateSidebar({ menu: kind });
  },
  notificationsOpened: () => { void window.FigmigFilesReact.loadNotifications(); },
  modalOpen: () => isUpgradeModalOpen() || isProfileModalOpen(),
});
function closeContextMenu(options = {}) { window.FigmigFilesReact.closeFilesContextMenu(options.restoreFocus === true); }

function syncFilterLabels() {
  window.FigmigFilesReact.updateCollectionControls({ labels: {
    ...filterState,
    sort: activePageRoute === 'all-projects' ? projectSortState.sort
      : activePageRoute === 'drafts' ? draftsSortState.sort
      : activePageRoute === 'project' ? 'Last modified' : filterState.sort,
  } });
}

function syncFilterChips() {
  window.FigmigFilesReact.updateCollectionControls({ visibleFilters: Array.from(visibleFilterKinds()) });
}

function syncTabButtons() {
  window.FigmigFilesReact.updateCollectionControls({
    route: activePageRoute, filesTab: activeFilesTab, trashTab: activeTrashTab,
  });
  syncFilterChips();
  if (grid) {
    const config = filesTabConfigs[activeFilesTab] || filesTabConfigs["recently-viewed"];
    grid.setAttribute("aria-label", activePageRoute === "all-projects" ? `${currentWorkspace().label} projects` : config.ariaLabel);
  }
}

function closeFloatingMenu(options = {}) { window.FigmigFilesReact.closeFilesFloatingMenu(options.restoreFocus === true); }

function isFilterMenuKind(kind) {
  return !!window.FigmigFilesReact.collectionFilterMenu(kind);
}

function visibleFilterKinds() {
  if (activePageRoute === "admin") {
    return new Set();
  }
  if (activePageRoute === "trash" && activeTrashTab === "projects") {
    return new Set();
  }
  if (activePageRoute === "all-projects") {
    return new Set(["sort"]);
  }
  if (activePageRoute === "project") {
    return new Set(["files", "sort"]);
  }
  if (activePageRoute === "drafts") {
    // Personal drafts have no organization scope. Keep Figmig's tag filter.
    return new Set(["tag-filter", "files", "sort"]);
  }
  const config = filesTabConfigs[activeFilesTab] || filesTabConfigs["recently-viewed"];
  // Tasks 305 + 316 — tag chip is shown on every document route /
  // tab so the user can re-tag or filter regardless of how they
  // got to the list.
  return new Set([...config.visibleFilters, "tag-filter"]);
}

function syncSidebarRoutes() {
  window.FigmigFilesReact.updateSidebar({ route: activePageRoute });
  // Drafts route enables the Design pill unconditionally; other
  // routes inherit workspace-role gating.
  if (typeof syncDesignPillState === 'function') {
    try { syncDesignPillState(); } catch (_) { /* defensive */ }
  }
}

function syncPageChrome() {
  // Task 252 — the org-admin route reuses the workspace-admin
  // chrome shell (hides primary sidebar/toolbar/tabs) so the
  // dedicated view feels like a real admin console rather than
  // a card grid with extra markup overlaid.
  const isAdminRoute = activePageRoute === "admin" || activePageRoute === "org-admin";
  if (filesApp) {
    filesApp.classList.toggle("is-admin-console", isAdminRoute);
  }
  if (filesMain) {
    filesMain.setAttribute("data-page-route", activePageRoute);
    filesMain.setAttribute("data-active-admin-page", activePageRoute === "admin" ? activeAdminPage : "");
  }
  window.FigmigFilesReact.updateToolbar({ route: activePageRoute, title: activePageTitle(), favorite: projectFavoriteActive });
  window.FigmigFilesReact.updateCollectionControls({ route: activePageRoute });
  if (grid) {
    const label = activePageRoute === "all-projects"
      ? `${currentWorkspace().label} projects`
      : activePageRoute === "project"
        ? `${currentProjectDetail()?.name || "Project"} files`
        : activePageRoute === "trash" && activeTrashTab === "projects"
          ? "Trashed projects"
        : (filesTabConfigs[activeFilesTab] || filesTabConfigs["recently-viewed"]).ariaLabel;
    grid.setAttribute("aria-label", label);
  }
  document.title = activePageRoute === "all-projects" || activePageRoute === "project"
    ? `${currentWorkspace().label} - Figmig Files`
    : activePageRoute === "admin"
      ? `${currentWorkspace().label} Admin Console - Figmig Files`
    : activePageRoute === "org-admin"
      ? `${(findOrgById(orgAdminRoute().id)?.name) || 'Organization'} Admin - Figmig Files`
    : "Figmig Files";
  syncFilterLabels();
  syncAdminSidebarChrome();
  syncSidebarRoutes();
}



window.FigmigFilesReact.connectSettingsPreferences({
  identity: settingsFormIdentity,
  request: (url, init) => authFetch(url, init, { handlePlanLimit: false }),
  toast: (message) => showToast(message),
  applyTheme: (mode) => window.FigmigFilesTheme.apply(mode),
  changed: () => {
    renderProfileModalLayer();
    if (openFloatingMenuKind === 'profile') renderAccountPopover();
  },
});
function selectThemeMode(mode) {
  if (!isValidThemeMode(mode)) return;
  window.FigmigFilesReact.selectSettingsTheme(mode);
  showToast(`Theme set to ${themeModeLabel(mode)}`);
  closeFloatingMenu();
  profileButton?.focus({ preventScroll: true });
}
function applyThemeMode(mode) { window.FigmigFilesTheme.apply(mode); }

function accountSwitcherModel() {
  const accounts = loadAccounts();
  const active = accounts.find((a) => a && a.active) || activeAccount() || {
    user_id: '', email: accountProfile.email, display_name: accountProfile.name, avatar_url: accountProfile.avatar, active: true,
  };
  const activeKey = accountIdentityKey(active);
  return [active, ...accounts.filter((a) => a && a !== active && accountIdentityKey(a) !== activeKey)].map((a) => ({
    id: a.user_id || a.email || '', active: !!a.active || accountIdentityKey(a) === activeKey,
    label: a.display_name || a.email || 'Unknown', email: a.email && a.display_name ? a.email : '',
    avatar: userAvatarModel(a),
  }));
}

function renderAccountPopover() {
  if (!floatingMenu) return;
  window.FigmigFilesReact.renderFloatingMenu(floatingMenu, {
    type: 'account', name: accountProfile.name, email: accountProfile.email,
    avatar: userAvatarModel({ avatar_url: accountProfile.avatar, display_name: accountProfile.name, email: accountProfile.email, user_id: accountProfile.user_id }),
    communityEmail: accountProfile.email || activeAccount()?.email || '', hasCommunity: !!communityProfileState.profile,
    theme: activeThemeMode, themes: accountThemeItems, accounts: accountSwitcherModel(),
  });
}

// Notifications owns account-scoped feed, commands, polling and realtime.
// This seam supplies host capabilities; it holds no notification state.
window.FigmigFilesReact.connectNotifications({
  identity: () => {
    const auth = readStoredAuthRaw();
    return auth?.access_token ? accessTokenSubject(auth.access_token) || accountIdentityKey(activeAccount()) : '';
  },
  userId: () => currentUserId || activeAccount()?.user_id || '',
  sources: () => (apiWorkspaces || []).map((workspace) => ({ id: workspace.id, label: workspace.name || 'Workspace' })),
  readSource(identity) {
    try {
      const owner = localStorage.getItem('figma.notif_filter.owner');
      if (owner && owner !== identity) return null;
      const source = localStorage.getItem('figma.notif_filter');
      if (source && !owner) localStorage.setItem('figma.notif_filter.owner', identity);
      return source;
    } catch { return null; }
  },
  saveSource(source, identity) {
    try { localStorage.setItem('figma.notif_filter', source); localStorage.setItem('figma.notif_filter.owner', identity); } catch { /* disabled storage */ }
  },
  request: (url, init) => authFetch(url, init, { handlePlanLimit: false }),
  ticketUrl: (ticket) => {
    if (!window.FigmaUserEventsTransport?.resolveWebSocketUrl) throw new Error('Notification transport unavailable.');
    return window.FigmaUserEventsTransport.resolveWebSocketUrl({ ticket, realtimeBase: window.FIGMA_REALTIME_WS_BASE || '', apiBase: window.FIGMA_API_BASE || FIGMA_API_BASE || '', locationHref: window.location.href });
  },
  now: () => Date.now(),
  confirmReadAll(scope, label) {
    const workspace = scope.workspace && label ? ` in "${label}"` : '';
    const scopeLabel = `${scope.request ? ' in Requests' : ''}${workspace}`;
    return showAppConfirmModal(`Mark all notifications${scopeLabel} as read?`, { title: 'Mark all as read?', confirmLabel: 'Mark all as read' });
  },
  toast: (message) => showToast(message),
  dismiss: () => closeFloatingMenu(),
  navigate: (url, external) => { if (external) window.open(url, '_blank', 'noopener,noreferrer'); else window.location.href = url; },
  viewerPath: FIGMA_VIEWER_PATH,
  documentsChanged: (workspaceId, reload) => {
    if (workspaceId) void invalidateDocumentsCache(workspaceId);
    if (reload) void loadDocsForActiveRoute();
  },
  workspaceLeft: (workspaceId) => {
    window.FigmigFilesReact.removeFilesWorkspace(workspaceId);
    rebuildWorkspaceMenuFromApi();
    window.FigmigFilesReact.syncNotificationSources();
    void bootstrapFromApi();
  },
  refreshAccount: () => bootstrapFromApi(),
  avatar: (row) => userAvatarModel({ avatar_url: row.actor_avatar_url, display_name: row.actor_display_name, email: row.actor_email, user_id: row.actor_user_id }),
  relativeTime: (iso) => relativeTime(iso),
  badge: (unreadCount) => window.FigmigFilesReact.updateSidebar({ unreadCount }),
  changed: () => { if (openFloatingMenuKind === 'notifications') renderNotificationsPopover(); },
});
function renderNotificationsPopover() {
  if (floatingMenu) window.FigmigFilesReact.renderFloatingMenu(floatingMenu, window.FigmigFilesReact.notificationsMenuModel());
}

// M14.x: all help-popover targets are external services we don't
// host (Help Center, support forum, etc.). Until a real backend
// for them exists, mark them coming-soon visually — same
// is-coming-soon class the sidebar + product pills use.
function renderHelpPopover() {
  if (floatingMenu) window.FigmigFilesReact.renderFloatingMenu(floatingMenu, { type: 'help', items: utilityMenuGroups.help });
}

function renderFloatingFilterMenu(kind) {
  const model = window.FigmigFilesReact.collectionFilterMenu(kind);
  if (model && floatingMenu) window.FigmigFilesReact.renderFloatingMenu(floatingMenu, model);
}

// Tasks 305 + 316 — dynamic listbox for the "All tags" chip.
// The body changes shape across three states (loading, empty,
// populated) so it gets its own render rather than borrowing
// `renderFloatingFilterMenu`'s static-options path.
function renderFloatingTagFilterMenu() {
  if (!floatingMenu) return;
  window.FigmigFilesReact.renderFloatingMenu(floatingMenu, {
    type: 'tags', selected: activeTagFilter || '',
    loading: workspaceTagsState.loading, loaded: workspaceTagsState.loaded,
    tags: workspaceTagsState.list.map((row) => ({ tag: String(row.tag || ''), count: Number.isFinite(row.doc_count) ? row.doc_count : 0 })),
  });
}

function renderProjectCreateMenu(kind = 'project-create') {
  if (floatingMenu) window.FigmigFilesReact.renderFloatingMenu(floatingMenu, { type: 'creation', mode: kind });
}

function renderProjectMenu() {
  if (floatingMenu) window.FigmigFilesReact.renderFloatingMenu(floatingMenu, { type: 'actions', variant: 'project', label: `${currentProjectName()} actions` });
}

function renderTeamTitleMenu() {
  if (floatingMenu) window.FigmigFilesReact.renderFloatingMenu(floatingMenu, { type: 'actions', variant: 'team', label: `${currentWorkspace().label} team actions` });
}



function renderFloatingMenuKind(kind) {
  if (kind === "project-create" || kind === "draft-create" || kind === "product-more") {
    renderProjectCreateMenu(kind);
    return;
  }
  if (kind === "project-menu") {
    renderProjectMenu();
    return;
  }
  if (kind === "team-title-menu") {
    renderTeamTitleMenu();
    return;
  }
  if (kind === "tag-filter") {
    renderFloatingTagFilterMenu();
    // Lazy-load on open / re-open if the cache is empty, mismatched
    // against the current workspace, or marked stale via
    // `invalidateWorkspaceTagsCache`.
    const stale =
      !workspaceTagsState.loaded ||
      workspaceTagsState.workspaceId !== apiWorkspaceId;
    if (apiWorkspaceId && stale && !workspaceTagsState.loading) {
      void loadAndRenderWorkspaceTags();
    }
    return;
  }
  if (isFilterMenuKind(kind)) {
    renderFloatingFilterMenu(kind);
    return;
  }
  if (!floatingMenu) {
    return;
  }
  if (kind === "workspace") {
    renderWorkspacePopover();
  } else if (kind === "profile") {
    renderAccountPopover();
  } else if (kind === "notifications") {
    renderNotificationsPopover();
  } else if (kind === "help") {
    renderHelpPopover();
  }
}

function openFloatingMenu(kind, button) { window.FigmigFilesReact.openFilesFloatingMenu(kind, button); }

function menuItemsForCard(card) {
  return FigmaFilesContextWorkflow.menuItemsForCard(card, {
    hasFreshPublicToken: window.FigmigFilesReact.hasFreshPublicLink(card.id),
    publicShareEnabled: publicShareFeatureEnabled === true,
  });
}

function renderContextMenu(cardId, clientX, clientY, triggerElement = null) {
  const card = findCard(cardId);
  if (!card) return;
  window.FigmigFilesReact.openFilesContextMenu({
    owner: 'document', id: card.id, title: card.title, items: menuItemsForCard(card),
  }, { x: clientX, y: clientY }, triggerElement instanceof HTMLElement ? triggerElement : null);
}
