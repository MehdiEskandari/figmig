// React/Zustand owns the workspace settings/member dialog and its requests.
window.FigmigFilesReact.connectWorkspaceDialog({
  request: (url, init) => authFetch(url, init, { handlePlanLimit: false }),
  scope() {
    const ws = apiWorkspaces.find(row => row.id === apiWorkspaceId);
    return { workspaceId: apiWorkspaceId || '', identity: settingsFormIdentity(), userId: currentUserId || '', route: `${activePageRoute}:${activeAdminPage}:${activeProjectDetailId || ''}`, role: ws?.your_role || '', name: ws?.name || '', plan: ws?.plan || '' };
  },
  profileChanged(profile) {
    window.FigmigFilesReact.updateFilesWorkspace(profile);
    window.FigmigFilesReact.invalidateWorkspaceSettings(profile.id);
    window.FigmigFilesReact.invalidateWorkspaceDashboard(profile.id);
    window.FigmigFilesReact.invalidateWorkspaceBilling(profile.id);
    rebuildWorkspaceMenuFromApi(); syncWorkspaceRow(); renderCards();
  },
  membersChanged(id) {
    void invalidateMembersCache(id);
    window.FigmigFilesReact.invalidateWorkspacePeople(id);
    window.FigmigFilesReact.invalidateWorkspaceDashboard(id);
    window.FigmigFilesReact.invalidateWorkspaceBilling(id);
    window.FigmigFilesReact.invalidateWorkspaceSettings(id);
  },
  confirmRemove: member => showAppConfirmModal(`Remove ${member.display_name || member.email || 'this member'} from the workspace?`, { title: 'Remove member?', confirmLabel: 'Remove', tone: 'danger' }),
  cancelConfirmation: () => window.FigmigFilesReact.dismissDialog(),
  notify: message => showToast(message), modalChanged: () => syncBodyModalState(), upgrade: trigger => openUpgradeModal(trigger),
});
function openWorkspaceSettingsModal(trigger = workspaceTeamButton) {
  const opener = filesModalReturnFocus(trigger);
  closeContextMenu(); closeFloatingMenu();
  window.FigmigFilesReact.showWorkspaceDialog(opener);
}
function closeWorkspaceSettingsModal(options = {}) { window.FigmigFilesReact.closeWorkspaceDialog(options); }

function activateLifecycleWorkspace(id, reason = 'create') {
  return window.FigmigFilesReact.activateFilesWorkspace(id, reason);
}
window.FigmigFilesReact.connectWorkspaceLifecycle({
  request: (url, init) => authFetch(url, init),
  scope() {
    const workspace = apiWorkspaces.find(row => row.id === apiWorkspaceId);
    return { identity: settingsFormIdentity(), workspaceId: apiWorkspaceId || '',
      route: `${activePageRoute}:${activeAdminPage}:${activeProjectDetailId || ''}`, name: workspace?.name || '', role: workspace?.your_role || '' };
  },
  created(workspace) {
    window.FigmigFilesReact.updateFilesWorkspace(workspace);
    rebuildWorkspaceMenuFromApi(); activateLifecycleWorkspace(workspace.id);
  },
  left(id) {
    window.FigmigFilesReact.removeFilesWorkspace(id);
    void invalidateProjectsCache(id); void invalidateDocumentsCache(id); void invalidateMembersCache(id);
    rebuildWorkspaceMenuFromApi(); activateLifecycleWorkspace(apiWorkspaces[0]?.id || '', 'leave');
  },
  modalChanged: () => syncBodyModalState(), notify: message => showToast(message),
});
function handleCreateWorkspace() {
  const opener = filesModalReturnFocus(workspaceTeamButton);
  closeFloatingMenu(); closeContextMenu();
  return window.FigmigFilesReact.showWorkspaceLifecycle('create', opener);
}

function handleWorkspaceAction(action) {
  if (action === 'request-seat') { openSeatRequestModal(workspaceTeamButton); return; }
  closeFloatingMenu();
  if (action === "create") {
    void handleCreateWorkspace();
    return;
  }
  if (action === "settings") {
    openWorkspaceSettingsModal();
    return;
  }
  showToast(compactText(action));
  if (workspaceTeamButton) {
    workspaceTeamButton.focus({ preventScroll: true });
  }
}

function leaveCurrentWorkspace() {
  const opener = filesModalReturnFocus(allProjectsTitleMenuButton || workspaceTeamButton);
  closeFloatingMenu(); closeContextMenu();
  return window.FigmigFilesReact.showWorkspaceLifecycle('leave', opener);
}

function handleUtilityAction(action) {
  // M13.7: intercept logout before the toast-only path picks it
  // up. The account dropdown's "Log out" item dispatches with
  // `action === "log-out"`.
  if (action === "log-out") {
    closeFloatingMenu();
    showToast('Signing out…');
    void performLogout();
    return;
  }
  if (action === "add-account") {
    // M14.x: send the user to /login/ with both the existing
    // `add=1` flag (the login app currently keys off this) and a
    // `return=/files/` so the user lands back here once the new
    // account is appended to `figma.accounts`. The
    // `action=add&returnTo=/files/` aliases are written too so a
    // future login-app refactor can switch to those without
    // breaking this caller.
    closeFloatingMenu();
    const ret = encodeURIComponent('/files/');
    window.location.assign(
      `${FIGMA_LOGIN_PATH}?add=1&action=add&return=${ret}&returnTo=${ret}`,
    );
    return;
  }
  if (action === "profile-edit") {
    openProfileModal(document.activeElement instanceof HTMLElement ? document.activeElement : profileButton, { tab: "account" });
    return;
  }
  if (action === "profile-photo") {
    openProfileModal(document.activeElement instanceof HTMLElement ? document.activeElement : profileButton, {
      tab: "account",
      focusSelector: '[data-settings-action="edit-avatar"]'
    });
    return;
  }
  if (action === "settings") {
    openProfileModal(document.activeElement instanceof HTMLElement ? document.activeElement : profileButton, { tab: "account" });
    return;
  }
  if (action === "desktop-app") return;
  if (action === "community-profile") {
    openProfileModal(profileButton, { tab: "community" });
    return;
  }
  if (action === "request-seat") {
    openSeatRequestModal(document.activeElement instanceof HTMLElement ? document.activeElement : profileButton);
    return;
  }
  if (action === "notifications-settings") {
    openProfileModal(document.activeElement instanceof HTMLElement ? document.activeElement : notificationsButton, {
      tab: "notifications",
      variant: "notifications"
    });
    return;
  }
  if (action === "notifications-mark-all") {
    void handleMarkAllNotifications();
    return;
  }
  const messages = {
    theme: "Theme options",
    "add-account": "Add account",
    "log-out": "Log out",
    "notifications-filter": "Notification source filter",
    "help-center": "Opened Help Center",
    "support-forum": "Opened Support Forum",
    "youtube-videos": "Opened YouTube videos",
    "release-notes": "Opened release notes",
    "legal-summary": "Opened legal summary",
    "submit-feedback": "Opened feedback form",
    "ask-community": "Opened community help",
    "contact-support": "Opened support contact",
    "report-abuse": "Opened abuse report",
    "change-language": "Opened language selector"
  };
  showToast(messages[action] || compactText(action));
  if ([
    "theme",
    "settings",
    "desktop-app",
    "community-profile",
    "add-account",
    "log-out",
    "submit-feedback",
    "ask-community",
    "contact-support",
    "report-abuse",
    "change-language"
  ].includes(action) || action.startsWith("help-")) {
    closeFloatingMenu();
  }
}

function handleMenuAction(action, cardId) {
  const returnFocus = contextMenuReturnFocus instanceof HTMLElement
    ? contextMenuReturnFocus
    : fileCardElement(cardId);
  closeContextMenu();
  if (action === "open") {
    openFile(cardId);
  } else if (action === "open-tab") {
    openFileInNewTab(cardId);
  } else if (action === "public-link") {
    // M-211: mint-or-copy a public viewer share-token. Async; the
    // toast lands once the POST returns (or immediately when we
    // already have a fresh token in memory).
    void copyPublicShareLink(cardId, returnFocus);
  } else if (action === "revoke-public-links") {
    void revokePublicShareLinks(cardId, returnFocus);
  } else if (action === "rename") {
    renameCard(cardId);
  } else if (action === "duplicate") {
    void duplicateCard(cardId, { returnFocus });
  } else if (action === "move") {
    void moveToProject(cardId, { returnFocus });
  } else if (action === "star") {
    toggleStar(cardId, false);
  } else if (action === "delete") {
    void deleteCard(cardId, { returnFocus });
  } else if (action === "add-tag") {
    void promptAddTagForCard(cardId);
  } else if (action === "restore") {
    // M13.9: trash view exposes a Restore option that flips
    // deleted_at back to NULL via POST /v1/documents/:id/restore.
    void restoreCard(cardId, { returnFocus });
  } else if (action === "delete-forever") {
    void purgeCard(cardId, { returnFocus });
  }
}

function syncEmptyTrashButton() {
  window.FigmigFilesReact.updateToolbar({ emptyTrashVisible: activePageRoute === 'trash' && activeTrashTab === 'files' && fileCards.length > 0 });
}

function emptyTrashFromToolbar() { return window.FigmigFilesReact.runFileCommand('empty-trash'); }
function purgeCard(cardId, options = {}) { return window.FigmigFilesReact.runFileCommand('purge', [cardId], { opener: options.returnFocus }); }

function restoreProjectFromTrash(projectId) { return window.FigmigFilesReact.runProjectCommand('restore', String(projectId)); }
function purgeProjectFromTrash(projectId, trigger) { return window.FigmigFilesReact.runProjectCommand('purge', String(projectId), { opener: trigger }); }
