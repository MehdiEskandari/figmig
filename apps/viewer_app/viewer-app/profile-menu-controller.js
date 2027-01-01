export function createObservedFollowUiController({
  getUiMinimized,
  setUiMinimized,
  isFollowingPeer,
}) {
  let restoreMinimized = null;

  function sync() {
    const following = isFollowingPeer?.() === true;
    if (following) {
      if (restoreMinimized === null) {
        restoreMinimized = getUiMinimized?.() === true;
      }
      setUiMinimized?.(true);
    } else if (restoreMinimized !== null) {
      const nextMinimized = restoreMinimized;
      restoreMinimized = null;
      setUiMinimized?.(nextMinimized);
    }
    return {
      following,
      restoreMinimized,
    };
  }

  return {
    sync,
    restoreMinimized: () => restoreMinimized,
  };
}

// Realtime/document commands remain authoritative here. React owns the profile
// control, its immutable presentation snapshot, and every popover interaction.
export function createProfileMenuController({
  viewerContext = {}, windowRef, spotlightFollowerCount, renderSpotlightStatusBar,
  closeZoomMenu, closePrototypeViewMenu, syncObservedFollowUi,
  editorUi,
}) {
  const win = windowRef || (typeof window === 'undefined' ? {} : window);
  const ui = editorUi || win.FigmigEditorUI;
  if (!ui) throw new Error('Editor interface could not load. Refresh the page.');
  const userId = person => String(person?.user_id || person?.id || '').trim();
  function currentProfileIdentity() {
    const me = viewerContext.me;
    return me && (me.display_name || me.email)
      ? { user_id: me.id || '', display_name: me.display_name || me.email, avatar_url: me.avatar_url || '', active: true }
      : { user_id: '', display_name: 'You', avatar_url: '', active: true };
  }
  function realtimeProfileViewers() {
    const viewers = win.FigmaViewerRealtime?.viewers;
    const rows = (Array.isArray(viewers) ? viewers : viewers instanceof Map ? [...viewers.values()] : viewers && typeof viewers === 'object' ? Object.values(viewers) : [])
      .filter(viewer => viewer && typeof viewer === 'object');
    const excludeUserId = userId(currentProfileIdentity());
    const collapse = win.FigmaPresenceRoster?.collapsePresenceSessions;
    if (typeof collapse === 'function') return collapse(rows, { excludeUserId });
    // The supported standalone fallback still excludes self and duplicate user
    // sessions; production uses the newest-active-session presence helper.
    const seen = new Set();
    return rows.filter(viewer => {
      const id = userId(viewer);
      if (!id) return true;
      if (id === excludeUserId || seen.has(id)) return false;
      seen.add(id); return true;
    });
  }
  function personSnapshot(person) {
    const id = userId(person), name = String(person?.display_name || person?.name || person?.email || 'Guest').trim() || 'Guest';
    return Object.freeze({ userId: id, sessionId: String(person?.session_id || '').trim(), name,
      avatarUrl: String(person?.avatar_url || person?.avatar || ''),
      color: String(win.FigmaViewerRealtime?.colorForUserId?.(id || name) || '#6b6b6b'),
      role: String(person?.role || '').trim().toLowerCase(), active: person?.active === true,
      observed: person?.observed === true || (!!id && win.FigmaViewerRealtime?.observedUserId === id), spotlight: person?.spotlight === true });
  }
  function findPeer(id) { return id ? realtimeProfileViewers().find(person => userId(person) === id) : null; }
  ui.connectProfileMenu({
    snapshot() {
      const self = currentProfileIdentity(), spotlightActive = win.FigmaViewerRealtime?.isSpotlightActive?.() === true;
      return Object.freeze({ actorKey: JSON.stringify([userId(self), viewerContext.documentId || '']),
        self: personSnapshot({ ...self, spotlight: spotlightActive }),
        peers: Object.freeze(realtimeProfileViewers().map(personSnapshot)), spotlightActive,
        followerCount: spotlightFollowerCount?.() || 0 });
    },
    closeOtherMenus() { closeZoomMenu?.({ restoreInput: true }); closePrototypeViewMenu?.(); },
    toggleFollow(id) {
      if (!findPeer(id)) return;
      win.FigmaViewerRealtime?.toggleObservedUser?.(id);
      syncObservedFollowUi?.();
    },
    toggleSpotlight() { win.FigmaViewerRealtime?.toggleSpotlight?.(); renderSpotlightStatusBar?.(); },
    requestSpotlight(id) { if (findPeer(id)) win.FigmaViewerRealtime?.requestSpotlight?.(id); },
    viewProfile(id) {
      const peer = findPeer(id); if (!peer) return;
      const CustomEventRef = win.CustomEvent || globalThis.CustomEvent;
      win.dispatchEvent(new CustomEventRef('figma:view-profile-requested', {
        detail: { userId: id, displayName: String(peer.display_name || peer.name || peer.email || 'Collaborator').trim() || 'Collaborator' },
      }));
      win.open('/files/', '_blank', 'noopener');
    },
  });
  return {
    renderProfileAvatars: () => ui.publishProfileMenu(),
    renderProfileMenu() { ui.publishProfileMenu(); renderSpotlightStatusBar?.(); },
    closeProfileMenu: (options = {}) => ui.closeProfileMenu(options),
  };
}
