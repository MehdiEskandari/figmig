// Seat forms, member writes and checkout state are owned by React/Zustand.
window.FigmigFilesReact.connectSeatDialogs({
  request: (url, init) => authFetch(url, init),
  scope() {
    const auth = readStoredAuthRaw();
    return {
      workspaceId: apiWorkspaceId || '',
      identity: auth?.access_token ? `${accountIdentityKey(activeAccount())}:${accessTokenSubject(auth.access_token) || auth.access_token}` : '',
      userId: accessTokenSubject(auth?.access_token) || activeAccount()?.user_id || currentUserId || '',
    };
  },
  notify: message => showToast(message),
  modalChanged: () => syncBodyModalState(),
  confirmRemove: member => showAppConfirmModal(`Remove ${member.display_name || member.email || 'this member'} from the workspace?`, { title: 'Remove member?', confirmLabel: 'Remove', tone: 'danger' }),
  membersChanged(id) {
    window.FigmigFilesReact.invalidateWorkspaceSettings(id);
    window.FigmigFilesReact.invalidateWorkspacePeople(id);
    void invalidateMembersCache(id);
    window.FigmigFilesReact.invalidateWorkspaceDashboard(id);
    window.FigmigFilesReact.invalidateWorkspaceBilling(id);
  },
  requestSent: id => window.FigmigFilesReact.invalidateWorkspaceDashboard(id),
});
function openAddSeatsModal(trigger, overview = null) {
  const opener = filesModalReturnFocus(trigger);
  closeContextMenu(); closeFloatingMenu();
  window.FigmigFilesReact.showSeatDialog('add', opener, overview || undefined);
}
function openManageSeatsModal(trigger) {
  const opener = filesModalReturnFocus(trigger);
  closeContextMenu(); closeFloatingMenu();
  window.FigmigFilesReact.showSeatDialog('manage', opener);
}
function openSeatRequestModal(trigger, source = 'dashboard') {
  const opener = filesModalReturnFocus(trigger);
  closeContextMenu(); closeFloatingMenu();
  window.FigmigFilesReact.showSeatDialog('request', opener, undefined, source);
}
